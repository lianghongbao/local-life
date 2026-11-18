// components/search-bar/search-bar.js
// 通用搜索框组件
//   - 左侧是城市定位(点击重新 GPS 定位),和搜索框合成一行,不单独占一层
//   - 输入态:回车 / 点击「搜索」触发 search 事件,带上 keyword
//   - 清除态:点 × 清空输入并触发 search 事件(keyword='' 表示取消搜索)
Component({
  properties: {
    // placeholder 输入框占位文案
    placeholder: { type: String, value: '搜索' },
    // keyword 当前关键词(受控,父组件回写)
    keyword: { type: String, value: '' },
    // minLength 最短关键词长度,不足时不允许提交
    //   后端 MySQL ngram 默认 token_size=2,单字匹配不到任何东西
    minLength: { type: Number, value: 2 },
    // autofocus 自动聚焦
    autofocus: { type: Boolean, value: false },
    // cityName 当前城市名(展示在搜索框左侧)
    cityName: { type: String, value: '' },
    // areaName 当前区名(可选,跟在城市名后面)
    areaName: { type: String, value: '' }
  },

  data: {
    // inputValue 输入框内的实时值(与 keyword 分离,避免父组件每次 setData 都打断输入)
    inputValue: ''
  },

  observers: {
    // 父组件改 keyword(如点了清除)时同步回输入框
    keyword(val) {
      if (val !== this.data.inputValue) {
        this.setData({ inputValue: val || '' })
      }
    }
  },

  lifetimes: {
    attached() {
      this.setData({ inputValue: this.properties.keyword || '' })
    }
  },

  methods: {
    onInput(e) {
      this.setData({ inputValue: e.detail.value })
    },

    onConfirm() {
      this._submit()
    },

    onTapSearch() {
      this._submit()
    },

    /**
     * 点左侧城市 → 通知父组件重新定位
     */
    onTapLocation() {
      this.triggerEvent('relocate', {})
    },

    _submit() {
      const kw = (this.data.inputValue || '').trim()
      // 长度不足:不触发搜索,提示用户
      if (kw.length > 0 && kw.length < this.properties.minLength) {
        wx.showToast({
          title: `至少 ${this.properties.minLength} 个字`,
          icon: 'none',
          duration: 1500
        })
        return
      }
      // 空关键词 = 取消搜索,父组件收到 keyword='' 就退出搜索态
      this.triggerEvent('search', { keyword: kw })
    },

    /**
     * 点 × 清空输入 → 退出搜索态
     */
    onTapClear() {
      this.setData({ inputValue: '' })
      this.triggerEvent('search', { keyword: '' })
    }
  }
})
