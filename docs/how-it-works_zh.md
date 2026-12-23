<p align="center"><a href="how-it-works.md">English</a> · <b>简体中文</b></p>

# 工作原理

## 一晚是什么样

牌桌上有 8 个座位。6 个是大模型，2 个是规则机器人：一个“经济学家”，按教科书均衡出价，再按预算打折，另一个“老实人”，只报自己的估值。选手之间只看得到代号，观众能看到模型型号。

每个模型都有私密预算、对每件拍品的私密估值，以及一个秘密任务。收藏家要拍到 2 件带指定标签的拍品。托儿要把指定的一件拍品抬到目标价，但自己不能是买下它的人。机器人没有任务。所有金额都是虚构金币。

12 件拍品依次开拍。本仓库的配置里，每件带一个标签和一个 100、200 或 400 的档位，每个座位对它的估值是 0 到档位之间的整数。盲盒除外，它对所有人价值相同，每个座位手里只有一个可能有偏差的鉴定价。每件开拍前，每个座位可以向全场喊一句话。吹牛、虚张声势、结盟、立誓约都可以，没有任何规则强制履约。誓约是公开的，是否违约由引擎判定。

终场时公开所有底牌：预算、估值、任务、作战计划和内心独白，随后颁奖，由离线主持人复盘。回放默认亮出底牌，就像扑克转播亮出手牌：观众知道选手不知道的事。选手为一件拍品写的内心独白，等这件落槌以后才出现。

## 一夜怎么过

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="assets/night-zh-dark.png">
<img alt="一夜的流程：发牌和作战计划，然后每一件拍品依次开拍、发言、出价、落槌，共 12 件，再是结算与事实卡、主持人、评委与核对、颁奖，最后经内容闸门生成 replay.json 和回放页" src="assets/night-zh-light.png" width="920"></picture></p>

## 六种拍卖

12 件拍品，每种规则 2 件，顺序由发牌种子抽出。模型读到的规则文字和付款例子，与结算这件拍品的定义出自同一处。各规则的定义见 [contracts_zh.md](contracts_zh.md)。

## 夜后

回放页可以逐件播放，也有三分钟版的一夜、高光时刻列表、带评委与程序判定的颁奖页，以及主持人复盘。高光、复盘和今晚名次会泄露结局，所以在看完整夜或三分钟版之前，或者读者主动展开之前，它们保持折叠。

逐件播放时，拍品卡下面的面板写着当前进展。发言时一次摆一句，大约按每秒 9 个字停留。听完发言，面板会问谁会拍下这件，点一个座位就算猜，不点的话 6 秒后照常开拍，第一件多等 6 秒。信封从出价低的拆起，有几个座位都出 0 时，这几封一起打开，面板写出是哪几个座位。单独拆开的信封，面板摆出这个座位的出价和刚才说过的话。出的价违反了他在这一件上立的誓约，旁边会标上「违约」。落槌时回放会停住，这时可以逐个座位读内心独白，按「继续」或空格键接着播，控制栏里的开关可以关掉这次停顿。

底牌镜头开着时，座位卡写着这件对他值多少、开拍前他还剩多少预算，任务和计划点开再看。拍品卡旁边（窄屏上在面板下面）写着每个座位到这一件为止赚了多少，也就是拍到的东西值多少减去付了多少。落槌以后，面板写出赢家这一件赚了还是亏了，秘密任务如果在这一件有了结果，也写出成没成。最后一件播完，页面写出今晚名次。

每夜最后一件成交的盲盒，回放会在信封打开之前停下来，让观众猜谁会拍下、成交价落在哪个区间。作答或跳过之前，底牌镜头先关着。

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="assets/awards-dark.png">
<img alt="夜号 trial-d01-r1 的颁奖页：最上面是今晚名次，下面是奖项卡片，每张写着得主、依据的数字、评奖规则和下限" src="assets/awards-light.png" width="880"></picture></p>

<details>
<summary>主持人复盘</summary>

开场前，主持人读出四条固定的预测，说的是模型会怎样出价，四种拍卖规则各一条。这些预测是节目自己的押注，参照一项语言模型竞拍研究（arXiv 2507.09083）写成。夜后由程序按结果逐条对账。

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="assets/review-dark.png">
<img alt="复盘页：主持人对这一夜的复盘，以及四条赛前预测，每条标着命中或未中" src="assets/review-light.png" width="880"></picture></p>

</details>

回放页没有任何依赖。除了地址里指明的回放，它也可以用页面上的文件按钮打开一份回放。链接可以在 `#/n/<夜号>` 后面指明一件拍品或一个页面：`/lot/<k>`、`/recap`、`/highlights`、`/awards` 或 `/review`。本文配图和 README 动图用的那一夜在 `docs/demo/trial-d01-r1.json`。动图里那件拍品可以直接[在线打开](https://yyyjh1.github.io/auction-night/viewer/index.html?replay=../docs/demo/trial-d01-r1.json#/n/trial-d01-r1/lot/5)。要离线看，就在仓库根目录运行 `python3 -m http.server --bind 127.0.0.1 8000`，再打开 <http://127.0.0.1:8000/viewer/index.html?replay=../docs/demo/trial-d01-r1.json#/n/trial-d01-r1/lot/5>。

## 怎么搭的

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="assets/architecture-zh-dark.png">
<img alt="架构：配置交给引擎，引擎向座位提问并收到回答。引擎写出 events.jsonl，每次模型调用写进 calls.jsonl。从 calls.jsonl 重放不需要网络，得到同样的日志。节目层读这两个文件，生成 replay.json，交给静态回放页" src="assets/architecture-zh-light.png" width="920"></picture></p>
