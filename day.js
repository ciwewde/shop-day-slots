// Mini Program page logic. The caller supplies an approved HTTPS endpoint.
Page({
  data: { day: '2027-01-01', phase: 'idle', rows: [], total: 0, advice: '' },
  onLoad() { this.requestDay(this.data.day) },
  onUnload() { ++this.seq },
  choose(e) { this.requestDay(e.detail.value) },
  retry() { this.requestDay(this.data.day) },
  requestDay(day) {
    const turn = this.seq = (this.seq || 0) + 1
    this.setData({ day, phase: 'pending', rows: [], total: 0, advice: '' })
    const fail = advice => {
      if (this.seq === turn) this.setData({ phase: 'failed', advice })
    }
    const url = (getApp().globalData || {}).sessionsUrl
    if (typeof url !== 'string' || !/^https:\/\/[^\s?#]+\/slots$/.test(url)) {
      return fail('请先配置项目的场次接口。')
    }
    // Preserve the date picked by the user across device time zones.
    wx.request({
      url, method: 'GET', data: { day }, timeout: 8000,
      success: ({ statusCode, data }) => {
        if (turn !== this.seq) return
        if (statusCode !== 200) return fail(statusCode === 400 ? '请重新选择有效日期。' : '未取得场次。')
        if (!data || data.day !== day || data.zone !== 'Asia/Shanghai' || !Array.isArray(data.items)) {
          return fail('日期、时区或列表格式不符。')
        }
        const rows = [], keys = new Set()
        let total = 0
        for (const item of data.items) {
          if (!item || typeof item.id !== 'string' || !item.id || keys.has(item.id) ||
              typeof item.localTime !== 'string' ||
              !/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}$/.test(item.localTime) ||
              !Number.isSafeInteger(item.left) || item.left < 0 || !Number.isSafeInteger(total + item.left)) {
            return fail('场次重复或数据不完整。')
          }
          total += item.left
          keys.add(item.id)
          rows.push({ id: item.id, clock: item.localTime, seats: item.left ? '余 ' + item.left + ' 位' : '已满' })
        }
        this.setData({ phase: rows.length ? 'ready' : 'empty', rows, total })
      },
      fail: () => fail('网络连接失败，请重试。')
    })
  }
})
