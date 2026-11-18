// components/location-bar/location-bar.js
// 定位控制器(无界面):负责 GPS 定位,把城市/区通过事件抛给父组件
//
// 为什么没有界面:
//   首页头部要压到两行以内(城市+搜索一行,公告一行),
//   单独一条定位条会占掉一行。这个组件只管定位,展示交给父组件
//   (通常是 search-bar 左侧的城市标签)。
//
// 定位流程(app.js bootstrapLocation 与本组件的分工):
//   app.js onLaunch → bootstrapLocation() 拿经纬度 → 后端 reverse → 写 storage
//   本组件 attached   → 优先读 app.globalData.bootstrapLocation(最新)
//                     → 没有再读 storage 缓存
//                     → 都没有才自己弹授权
//
// 为什么不用 storage 缓存打头:
//   app.js 的 bootstrap 是异步的,组件 attached 往往跑在它之前。
//   如果组件先读 storage 拿到 7 天前的旧位置就 return,
//   等 app.js 拿到新位置时没人通知页面刷新 → 页面一直按旧位置过滤。
//   所以这里改成"globalData 优先 + 轮询等 bootstrap",并且
//   只有位置真的变了才 emit change,避免每次进页面都重查一次。
const location = require('../../utils/location.js')

Component({
  properties: {
    // 是否自动定位(关掉则只展示 storage 里的位置,不弹授权)
    autoFetch: { type: Boolean, value: true }
  },

  data: {
    loaded: false,
    hasLocation: false,
    cityName: '',       // 城市名
    areaName: '',       // 区名
    cityAdcode: '',
    areaAdcode: '',
    authStatus: '',     // 'granted' | 'denied' | 'failed' | 'throttled' | ''
  },

  lifetimes: {
    attached() { this._init() }
  },

  methods: {
    /**
     * 初始化:globalData(最新) → storage 缓存 → 等 bootstrap → 弹授权
     */
    _init() {
      const app = getApp()
      const appStatus = (app && app.globalData && app.globalData.bootstrapLocationStatus) || ''
      const appLoc = app && app.globalData && app.globalData.bootstrapLocation

      // 1) app.js 已经定位好了(直接用,这是最新的)
      if (appStatus === 'granted' && appLoc && appLoc.city_name) {
        this._applyAndNotify(appLoc)
        return
      }

      // 2) app.js 还在跑 → 轮询等它,别自己抢着弹授权
      if (!appStatus) {
        this.setData({ loaded: false })
        this._waitForBootstrap(8000)
        return
      }

      // 3) app.js 已结束但没结果(denied/failed)
      if (appStatus === 'denied') {
        this.setData({ loaded: true, hasLocation: false, authStatus: 'denied', cityName: '' })
        return
      }

      // 4) 有 storage 缓存 → 展示缓存(但不弹授权,不打扰用户)
      const cached = location.readLocation()
      if (cached && cached.city_name && Date.now() - (cached.ts || 0) < 7 * 24 * 3600 * 1000) {
        this._applyLocation(cached)
        return
      }

      // 5) 什么都没有 → 自己弹授权
      this._doAuthorize()
    },

    /**
     * 轮询 globalData.bootstrapLocation 直到有结果或超时
     * @param {number} maxMs 最大等待毫秒
     */
    _waitForBootstrap(maxMs) {
      const app = getApp()
      const start = Date.now()
      const tick = () => {
        const s = (app && app.globalData && app.globalData.bootstrapLocationStatus) || ''
        const loc = app && app.globalData && app.globalData.bootstrapLocation
        if (s === 'granted' && loc && loc.city_name) {
          this._applyAndNotify(loc)
          return
        }
        if (s === 'denied') {
          this.setData({ loaded: true, hasLocation: false, authStatus: 'denied', cityName: '' })
          return
        }
        if (s === 'granted' || s === 'failed' || s === 'throttled') {
          this._doAuthorize()
          return
        }
        if (Date.now() - start >= maxMs) {
          this._doAuthorize()
          return
        }
        setTimeout(tick, 200)
      }
      tick()
    },

    /**
     * 应用位置到组件状态
     * @param {object} loc {city_adcode, city_name, area_adcode, area_name}
     */
    _applyLocation(loc) {
      this.setData({
        loaded: true,
        hasLocation: !!loc.city_name,
        cityName: loc.city_name || '',
        areaName: loc.area_name || '',
        cityAdcode: loc.city_adcode || '',
        areaAdcode: loc.area_adcode || '',
        authStatus: 'granted'
      })
    },

    /**
     * 定位成功 → 应用状态 + 通知父页面刷新
     * 位置真的变了才通知,否则页面会白重查一次
     * @param {object} loc {city_adcode, city_name, area_adcode, area_name}
     */
    _applyAndNotify(loc) {
      const cityAdcode = (loc && loc.city_adcode) || ''
      const areaAdcode = (loc && loc.area_adcode) || ''
      const changed = cityAdcode !== this.data.cityAdcode || areaAdcode !== this.data.areaAdcode
      this._applyLocation(loc)
      if (changed) {
        this.triggerEvent('change', {
          cityAdcode,
          cityName: (loc && loc.city_name) || '',
          areaAdcode,
          areaName: (loc && loc.area_name) || ''
        })
      } else {
        // 位置没变也要抛一次:父组件可能还没拿到城市名(比如首屏用的是缓存)
        this.triggerEvent('locate', {
          cityAdcode,
          cityName: (loc && loc.city_name) || '',
          areaAdcode,
          areaName: (loc && loc.area_name) || ''
        })
      }
    },

    /**
     * 重新定位一次(GPS)
     * 由 search-bar 左侧的城市标签点击触发(经父组件转发)
     */
    relocate() {
      wx.showLoading({ title: '定位中...', mask: true })
      this._fetchAndApply().finally(() => wx.hideLoading())
    },

    /**
     * 弹授权 + 定位
     * @param {Function} [onDone] 定位结束(成功或失败)后的回调
     */
    _doAuthorize(onDone) {
      wx.authorize({
        scope: 'scope.userLocation',
        success: () => {
          this._fetchAndApply().finally(() => { if (onDone) onDone() })
        },
        fail: (err) => {
          const isAuthErr = err && err.errMsg && err.errMsg.indexOf('authorize') >= 0
          const status = isAuthErr ? 'denied' : 'failed'
          const app = getApp()
          if (app && app.globalData) app.globalData.bootstrapLocationStatus = status
          this.setData({ loaded: true, authStatus: status, cityName: '' })
          if (isAuthErr) this._goOpenSetting()
          if (onDone) onDone()
        }
      })
    },

    async _fetchAndApply() {
      this.setData({ loaded: false })
      try {
        const loc = await this._wxGetLocation()
        if (loc && loc.__err) {
          this._onLocationFailed(loc.__err)
          return
        }
        // 8s 兜底:reverse 即使没返回也强制结束,避免"一直定位中"挂死 UI
        const reverse = await Promise.race([
          location.reverseLocation(loc.latitude, loc.longitude),
          new Promise((_, reject) => setTimeout(() => reject(new Error('reverse timeout')), 8000))
        ])
        if (!reverse) {
          this.setData({ loaded: true, authStatus: 'granted' })
          return
        }
        location.writeLocation(reverse)
        const app = getApp()
        if (app && app.globalData) {
          app.globalData.bootstrapLocationStatus = 'granted'
          app.globalData.bootstrapLocation = reverse
        }
        this._applyAndNotify(reverse)
      } catch (e) {
        this.setData({ loaded: true, authStatus: 'failed', cityName: '' })
      }
    },

    _onLocationFailed(err) {
      // wx.getLocation 2.17.0 起频率限制,errMsg 为 "getLocation:fail 频繁调用会增加电量损耗..."
      const msg = (err && err.errMsg) || ''
      const isThrottled = msg.indexOf('频繁') >= 0
      this.setData({
        loaded: true,
        authStatus: isThrottled ? 'throttled' : 'failed',
        cityName: ''
      })
      const app = getApp()
      if (app && app.globalData) {
        app.globalData.bootstrapLocationStatus = isThrottled ? 'throttled' : 'failed'
      }
      wx.showToast({
        title: isThrottled ? '定位太频繁,请稍后再试' : '定位失败,请重试',
        icon: 'none'
      })
    },

    _wxGetLocation() {
      return new Promise(function (resolve) {
        wx.getLocation({
          type: 'gcj02',
          isHighAccuracy: false,
          success: function (res) { resolve(res) },
          // 不 reject,改用 {__err} 透传,让上层 catch 区分频率限制/权限失败
          fail: function (err) { resolve({ __err: err }) }
        })
      })
    },

    _goOpenSetting() {
      wx.showModal({
        title: '需要定位权限',
        content: '为了给您推荐附近的信息,需要获取您的位置。是否前往设置开启？',
        confirmText: '去设置',
        cancelText: '暂不',
        success: async (res) => {
          if (!res.confirm) return
          const opened = await location.openLocationSetting()
          if (opened) this._fetchAndApply()
        }
      })
    }
  }
})
