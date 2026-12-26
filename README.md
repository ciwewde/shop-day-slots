# 哪天有位

**元旦还有 9 个位置，为什么页面会显示 12 个？**

这家虚构门店按北京时间排班，服务端记录 UTC 时间。小程序选中 2027 年 1 月 1 日。如果直接在 UTC 字符串上找 `2027-01-01`，就会漏掉 B、C，再多算第二天的 F。

| 场次 | UTC 时间 | 北京时间 | 余位 | 按 UTC 日期截取 | 按门店日期查询 |
| --- | --- | --- | ---: | :---: | :---: |
| A | 12-31 15:59:59.999 | 12-31 23:59:59.999 | 8 | | |
| B | 12-31 16:00 | **01-01 00:00** | 0 | | ✓ |
| C | 12-31 23:30 | **01-01 07:30** | 3 | | ✓ |
| D | 01-01 01:30 | **01-01 09:30** | 2 | ✓ | ✓ |
| E | 01-01 15:59:59.999 | **01-01 23:59:59.999** | 4 | ✓ | ✓ |
| F | 01-01 16:00 | 01-02 00:00 | 6 | ✓ | |
| **汇总** | | | | **3 场，余 12 位** | **4 场，余 9 位** |

## 日期由谁解释

1. [小程序页面](day.wxml)用日期选择器取值。[页面逻辑](day.js)原样发送 `GET /slots?day=2027-01-01`，不按手机时区转换。
2. [Java 接口](DaySlots.java)按门店时区 `Asia/Shanghai` 计算今天和明天的零点。查询条件为 `start >= from AND start < until`。这次的范围是 `[2026-12-31T16:00:00Z, 2027-01-01T16:00:00Z)`，下一个零点只归下一天。
3. 页面展示接口给出的门店时间。B 场显示已满，1 月 3 日显示没有场次。请求失败可重试。快速换日期时只接受最后一次查询的结果。

## 在本机复测

在同一目录准备 JDK 11 或更高版本和 Node.js 18 或更高版本。无需安装第三方库。

```sh
mkdir -p classes
javac -encoding UTF-8 --release 11 -d classes DaySlots.java
node check.cjs
```

预期输出

```text
2027-01-01   UTC slice: D E F / 12   Shanghai: B C D E / 9
PASS 390 loopback requests. wx.request simulated.
```

[测试脚本](check.cjs)启动只监听本机回环地址的 Java HTTP 服务，模拟 Page、getApp 和 wx.request，把页面参数送到真实的本机接口，再把响应交回页面逻辑。测试结束后服务停止。占位域名不会被访问。

覆盖跨年连续四天、2024 闰年每天、非法日期、重复参数、先发后到、失败重试和异常响应。已在 JDK 11 和 23 下分别以北京时间、UTC 和洛杉矶时间运行。样例日期限 2000 至 2099 年。

## 使用边界

使用 OpenAI Codex 辅助开发、测试和撰写说明。所有场次均为虚构。没有接入真实账号、数据库或支付，未在微信开发者工具或真机上验证。

接入小程序时，需将页面加入自己的项目，通过 `getApp().globalData.sessionsUrl` 提供已配置合法域名、以 `/slots` 结尾的 HTTPS 接口。请保留域名和证书校验。本机示例服务仅用于测试。参见微信的[日期选择器](https://developers.weixin.qq.com/miniprogram/dev/component/picker.html)、[网络请求](https://developers.weixin.qq.com/miniprogram/dev/api/network/request/wx.request.html)与[网络说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)。

## 适配范围

单个日期筛选页和对应的一个 Java 查询接口，按约定的脱敏字段离线适配，参考报价 **299 元**。包括字段对照、两端适配代码和可复跑的边界用例。范围不含真机测试、部署、预约写入或支付。
