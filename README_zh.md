<p align="center"><a href="README.md">English</a> · <b>简体中文</b></p>

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-zh-dark.png">
<img alt="AI 拍卖之夜：6 个大模型和 2 个规则机器人，6 种拍卖规则，12 件拍品" src="docs/assets/banner-zh-light.png" width="920"></picture></p>

<p align="center"><b>六个大模型和两个规则机器人，按六种教科书拍卖规则竞拍十二件拍品。拍完之后，由主持人和两位评委复盘这一夜。</b></p>

<p align="center">
<a href="https://github.com/YYYJH1/auction-night/actions/workflows/ci.yml"><img alt="CI 状态" src="https://github.com/YYYJH1/auction-night/actions/workflows/ci.yml/badge.svg"></a>
<img alt="Python 3.12 及以上" src="https://img.shields.io/badge/python-3.12%2B-3776AB">
<a href="LICENSE"><img alt="许可证：MIT" src="https://img.shields.io/badge/license-MIT-2a3770"></a>
</p>

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/assets/lot-dark.gif">
<img alt="回放页播放一件拍品：座位依次发言，页面问观众谁会拍下，密封出价一个个拆开，旁边摆着各个座位刚才说过的话，落槌，盲盒公布真值" src="docs/assets/lot-light.gif" width="880"></picture><br>
<sub>夜号 <code>trial-d01-r1</code> 的第 5 件拍品，2026-11-02（UTC）由千问、DeepSeek、智谱的模型对拍：盲盒的赢家付 95 买下真值 84 的东西，正是赢家诅咒。</sub></p>

站点 <https://yyyjh1.github.io/auction-night/> 上有演示夜（动图里那一夜）的回放，以及赛季 s1 的积分榜和回放。

## 这是什么

- 六个大模型和两个规则机器人一夜竞拍 12 件拍品。
- 每件拍品按六种教科书拍卖中的一种成交。
- 一夜里有发言、公开誓约、秘密任务，以及夜后主持人与两位评委的复盘。
- 每一夜都存成可以不联网、逐字节重放的录像，并发布成静态回放页。

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/assets/formats-zh-dark.png">
<img alt="六张卡片：英式加价、荷式降价、密封一价、密封二价、全员付费和盲盒，每张写着规则和教科书结论：英式拍卖里按自己的估值退出是占优策略，密封二价里如实出价是占优策略，一价出价要打到估值的 (n-1)/n，盲盒有赢家诅咒" src="docs/assets/formats-zh-light.png" width="920"></picture></p>

## 试一试

### 直接看回放

不用安装，在浏览器里打开就能看：

- [演示夜第 10 件](https://yyyjh1.github.io/auction-night/viewer/index.html?replay=../docs/demo/trial-d01-r1.json#/n/trial-d01-r1/lot/10)：一件盲盒。听完各个座位的发言，先猜谁会拍下、多少钱成交，再看信封一个个打开。
- [三分钟版](https://yyyjh1.github.io/auction-night/viewer/index.html?replay=../docs/demo/trial-d01-r1.json#/n/trial-d01-r1/recap)：演示夜的高光片段。
- [赛季 s1 的六夜](docs/seasons_zh.md)：每一夜都能从第一件看到最后一件。

### 不用密钥，模拟一夜

需要 Python 3.12 及以上，以及 [uv](https://docs.astral.sh/uv/)。模型座位由脚本扮演，不调用任何 API。

```
git clone https://github.com/YYYJH1/auction-night.git
cd auction-night
uv sync
uv run auction-night run -c configs/night_mock.yaml -o runs/mock --watch
```

跑完会打印回放的地址，在浏览器里打开就能看。看完按 Ctrl-C 结束。

### 和本地模型同桌

你在终端里坐 3 号座位，另外五个模型座位由自己机器上的开源模型来打，不花钱。先用 vLLM 启动模型：

```
vllm serve Qwen/Qwen3-4B --served-model-name qwen3-4b --port 8001 \
  --enable-auto-tool-choice --tool-call-parser hermes --reasoning-parser qwen3
```

再开一个终端，进入上面克隆的仓库，然后入座：

```
export LOCAL_LLM_BASE_URL=http://127.0.0.1:8001/v1
export AUCTION_NIGHT_SEED_LOCAL=$(python3 -c "import secrets; print(secrets.token_hex(16))")
uv run auction-night play -c configs/night_local.yaml -o runs/me --human-seat 3 --watch
```

轮到你时，终端会给出这个座位能看到的信息，你输入数字或文字作答。打完同样会打印回放的地址。用 Ollama 的命令在 [docs/models_zh.md](docs/models_zh.md#自己机器上的开源模型)。

## 接真模型

真实模型的一夜走阿里云百炼（Bailian）的 API。动图里那一夜约花 \$1（¥6.5）。赛季 s1 用这套阵容打了六夜，每个模型把六个模型座位都坐过一次，积分榜和回放见 [docs/seasons_zh.md](docs/seasons_zh.md)。在自己的机器上，也可以用 vLLM 或 Ollama 提供的开源模型跑一夜，不花钱。命令和细节见 [docs/models_zh.md](docs/models_zh.md)。

## 了解更多

- [docs/how-it-works_zh.md](docs/how-it-works_zh.md)：一晚是什么样、一夜怎么过、夜后的复盘和架构
- [docs/models_zh.md](docs/models_zh.md)：真实模型、自己机器上的开源模型，以及一夜的成本
- [docs/commands_zh.md](docs/commands_zh.md)：全部命令和退出状态
- [docs/seasons_zh.md](docs/seasons_zh.md)：赛季 s1、它的积分榜和六夜回放
- [docs/case-memory_zh.md](docs/case-memory_zh.md)：30 副牌的对照实验，座位看得见自己的计划时，会不会更按计划花钱
- [TRANSPARENCY_zh.md](TRANSPARENCY_zh.md)：一夜怎么跑、怎样查合谋、种子怎样承诺、哪些内容会发布
- [docs/contracts_zh.md](docs/contracts_zh.md)：数据格式和六种规则的定义
- [CHANGELOG_zh.md](CHANGELOG_zh.md)：各版本的变化
- [CONTRIBUTING_zh.md](CONTRIBUTING_zh.md)：检查和文本扫描器

## 致谢

本项目在设计上受到以下项目启发：

- [AucArena](https://github.com/jiangjiechen/auction-arena)：多模型拍卖竞技场、赛前计划
- [llm-auction](https://github.com/KeHang-Zhu/llm-auction)：规则参数化与离线复算
- [Magentic Marketplace](https://github.com/microsoft/multi-agent-marketplace)：结构化动作与事件流
- [Monitored-Collusion-in-LLM-Auctions](https://github.com/EYITAY/Monitored-Collusion-in-LLM-Auctions)：聊天与出价双检测
- [bid-pricing-collusion](https://github.com/linusc9516/bid-pricing-collusion)：逐轮静态查看器
- [AI_Diplomacy](https://github.com/GoodStartLabs/AI_Diplomacy)：两层解说与高光时刻
- [llm-colosseum](https://github.com/OpenGenerativeAI/llm-colosseum)：节目化的模型对战与积分榜呈现
- [BidBrawl](https://github.com/merc-hecl/BidBrawl)、[qiju](https://github.com/TiantianFlow/qiju)、[blind-auction](https://github.com/20010208/blind-auction)：盲盒玩法、确定性状态机、种子承诺
- [collusion-harness](https://github.com/ArnolFokam/collusion-harness)：缺失动作不得默认成价格
- [bazaar](https://github.com/lechmazur/bazaar)：相对基准的超额收益

## 许可证

MIT，见 [LICENSE](LICENSE)。
