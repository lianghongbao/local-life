// pages/posts/posts.js
// 信息分类页：4 大类目切换 + 列表
const { request } = require('../../utils/api.js')
const { POST_TYPES, POST_TYPE_MAP, POST_STATUS_MAP, HIDDEN_POST_TYPE_IDS } = require('../../utils/constants.js')
const { parseImages, defaultImg, relativeTime } = require('../../utils/util.js')

Page({
  data: {
    types: POST_TYPES.filter((t) => !HIDDEN_POST_TYPE_IDS.includes(t.id)),
    activeType: 0,
    list: [],
    loading: false,
    finished: false,
    page: 1,
    pageSize: 10,
    areaAdcode: '',
    cityAdcode: '',
    // 城市名/区名:展示在搜索框左侧
    cityName: '',
    areaName: '',
    // keyword 搜索关键词(空=不搜索,正常浏览)
    keyword: ''
  },

  onLoad(query) {
    // 支持 home 跳过来带 type（navigateTo 场景）
    const t = parseInt(query.type || '0', 10)
    if (!isNaN(t)) {
      this.setData({ activeType: t })
    }
    // 启动时尝试读 storage 里的 adcode
    try {
      const cached = wx.getStorageSync('userLocation')
      // city 和 area 都可能有(GPS 反查出来的),两个都要记下来
      if (cached && (cached.city_adcode || cached.area_adcode)) {
        this.setData({
          cityAdcode: cached.city_adcode || '',
          areaAdcode: cached.area_adcode || '',
          // 搜索框左侧的城市标签:先按缓存填,GPS 回来后会被 onLocate 覆盖
          cityName: cached.city_name || '',
          areaName: cached.area_name || ''
        })
      }
    } catch (_) {}
    this.loadList(true)
  },

  onShow() {
    // 支持 home 通过 switchTab 跳过来（tabBar 页无法 navigateTo）
    const pending = getApp().globalData._pendingPostType
    if (pending != null) {
      getApp().globalData._pendingPostType = null
      if (pending !== this.data.activeType) {
        this.setData({ activeType: pending })
        this.loadList(true)
      }
    }
  },

  onPullDownRefresh() {
    this.loadList(true).finally(() => wx.stopPullDownRefresh())
  },

  onReachBottom() {
    if (this.data.finished || this.data.loading) return
    this.loadList(false)
  },

  onTypeChange(e) {
    const t = parseInt(e.currentTarget.dataset.id, 10)
    if (t === this.data.activeType) return
    this.setData({ activeType: t })
    this.loadList(true)
  },

  async loadList(reset) {
    const page = reset ? 1 : this.data.page
    this.setData({ loading: true })
    try {
      const queryData = {
        type: this.data.activeType,
        page,
        page_size: this.data.pageSize
      }
      // 区优先(粒度更细);没选区才退到城市
      if (this.data.areaAdcode) {
        queryData.area_adcode = this.data.areaAdcode
      } else if (this.data.cityAdcode) {
        queryData.city_adcode = this.data.cityAdcode
      }
      // 有关键词时带上(后端按标题+正文全文检索,并按相关度排序)
      if (this.data.keyword) {
        queryData.keyword = this.data.keyword
      }
      const res = (await request({
        url: '/api/v1/posts',
        data: queryData,
        auth: false,
        // reset 时（首屏 / 切类目 / 下拉刷新）首次加载 silent，避免冷启动弹错
        silent: reset && page === 1
      })) || { list: [], total: 0 }
      const list = (res.list || []).map((it) => this.formatItem(it))
      this.setData({
        list: reset ? list : this.data.list.concat(list),
        page: page + 1,
        finished: list.length < this.data.pageSize
      })
    } catch (e) {
    } finally {
      this.setData({ loading: false })
    }
  },

  /**
   * 搜索框提交
   * @param {object} e detail.keyword 关键词(空串=清除搜索)
   */
  onSearch(e) {
    const keyword = (e.detail && e.detail.keyword) || ''
    if (keyword === this.data.keyword) return
    this.setData({ keyword })
    // 搜索结果从头开始,不带旧页码
    this.loadList(true)
  },

  /**
   * 点击「清除」退出搜索态
   */
  onClearSearch() {
    if (!this.data.keyword) return
    this.setData({ keyword: '' })
    this.loadList(true)
  },

  onLocationChange(e) {
    const d = (e && e.detail) || {}
    // GPS 定位回传:区优先(区粒度更细),没定位到区则用城市
    const areaAdcode = d.areaAdcode || ''
    const cityAdcode = d.cityAdcode || areaAdcode
    const cityName = d.cityName || ''
    const areaName = d.areaName || ''
    if (areaAdcode === this.data.areaAdcode && cityAdcode === this.data.cityAdcode) return
    this.setData({ cityAdcode, areaAdcode, cityName, areaName })
    // 换位置后刷新当前类目列表
    this.loadList(true)
  },

  /**
   * 位置没变时的定位回调:只同步城市/区名,不重查
   * @param {object} e detail {cityAdcode, cityName, areaAdcode, areaName}
   */
  onLocate(e) {
    const d = (e && e.detail) || {}
    this.setData({
      cityName: d.cityName || '',
      areaName: d.areaName || ''
    })
  },

  /**
   * 点搜索框左侧城市 → 让定位控制器重新 GPS 定位
   */
  onRelocate() {
    const loc = this.selectComponent('#locBar')
    if (loc && typeof loc.relocate === 'function') loc.relocate()
  },

  formatItem(it) {
    const imgs = parseImages(it.images)
    const t = POST_TYPE_MAP[it.type] || { name: '' }
    return {
      ...it,
      cover: imgs[0] || defaultImg(),
      typeName: t.name,
      typeEmoji: t.emoji || '📌',
      time: relativeTime(it.created_at),
      statusInfo: POST_STATUS_MAP[it.status] || { name: '', color: '#999' }
    }
  },

  onItemTap(e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: `/pages/post-detail/post-detail?id=${id}` })
  },

  onPublish() {
    const url = `/pages/post-create/post-create?type=${this.data.activeType || 1}`
    if (getApp().requireLogin()) {
      // 弹窗带「取消」，用户可以不登录直接返回继续浏览（审核要求）
      // 登录成功后接着去发布页,不用再点一次
      getApp().promptLogin('发布信息', { redirect: url })
      return
    }
    wx.navigateTo({ url })
  }
})
