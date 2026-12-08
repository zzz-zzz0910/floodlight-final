# Floodlight Final · 灯光决赛

![make.fun](https://make.fun/badge/best-soccer-game-20261207-1600.svg)
![rank](https://make.fun/badge/best-soccer-game-20261207-1600/zzz-zzz0910/floodlight-final/rank.svg)
![reward](https://make.fun/badge/best-soccer-game-20261207-1600/zzz-zzz0910/floodlight-final/reward.svg)

[Make the best soccer game — make.fun](https://make.fun/bounty/best-soccer-game-20261207-1600)

天黑前最后的决赛：3 分钟德比，灯光随时间熄灭，每进一球点亮一盏灯；终场哨响时领先者捧杯。

## 玩法

- 5v5 俯视足球赛，3 分钟一场，金黄主队 FLOODLIGHT 对阵天蓝客队 RIVALS。
- **WASD / 方向键**移动带球队员，**空格**射门，**鼠标点击**队友传球、点击对方球门瞄准射门，**Shift** 冲刺（耗体力）。
- 队友与对手都有简单 AI：门将扑救、后卫回防、前锋跑位射门；球有速度、摩擦、弹框和升空。
- 灯光机制：夜色随时间加深，主队每进一球点亮一盏灯并恢复亮度（+30 秒灯光），客队进球则熄灭一盏；门将站住门线、飞身扑救，后卫贴身抢断。
- 进球横幅 GOAL! + 解说行 + WebAudio 合成的观众欢呼与哨声；终场哨响出结算屏（比分、胜/平/负、射门与控球统计、奖杯、再来一局）。

## 本地运行

```sh
node serve.ts
```

然后打开 http://localhost:8080 。全程离线，无网络请求。

摆拍截图（决定性画面）：`?shot=start|play|goal|end&seed=1`。
