# magpie-agent-uebox

让 [UEBox（虚幻盒子）](https://github.com/ueboxai/uebox) 作为 Agent 出现在 [magpie](https://github.com/yetone/magpie) 的 Agents 页，用 magpie 的网关当中转：模型列表、多账号、故障切换、用量统计都由 magpie 提供。

## 它做了什么

UEBox 没有可被外部写入的“接入协议”，它的服务商配置是 `%APPDATA%\unreal-box\models.json`（`providers` 是数组）。magpie 的 Agent 插件只会按键路径写配置，数组会被整段替换，所以分两步：

1. `uebox.agent.js`（在 magpie 进程内运行）：magpie 在 Agents 页打开 UEBox 时，把网关地址、key 和当前模型列表写进 `~/.config/magpie/uebox-link.json`。
2. `index.mjs`（在插件宿主里运行）：监听该文件和 `models.json`，把一个 id 为 `magpie` 的服务商（`openai-responses`，指向 `<网关>/v1`）合并进 `providers`，其余服务商和 `roles` 原样保留；关闭时只删掉这一项。

请求带 `Authorization: Bearer magpie-uebox`，magpie 的用量里会记成 `uebox`。key 用 UEBox 的 `shell` 引用（`echo magpie-uebox`），不把明文写进 `models.json`。

首次改动前会把原文件备份为 `models.json.magpie-backup`（只备份一次）。

## 使用

```sh
magpie plugin add D:\插件\magpie插件\magpie-agent-uebox
magpie uebox magpie        # 接入（也可在 Agents 页点 UEBox 的开关）
magpie uebox default       # 断开，models.json 还原
```

接入后在 UEBox 打开 设置 → 模型，把「默认模型 → 对话」指向 `magpie` 下的模型。UEBox 会缓存 `models.json`，打开设置页或重启后才会读到新内容。

## 测试

```sh
npm test      # 7 项，全部在临时目录里跑，不碰真实配置
```

## 已验证 / 未验证

已验证：插件被 magpie 识别为 UEBox 行；接入后 `models.json` 多出 `magpie` 服务商（88 个模型）；用其中的 key 引用经 magpie 调 `deepseek/deepseek-flash` 返回 200，用量记录归到 `uebox`；断开后 `models.json` 与接入前逐字段一致。

未验证：在运行中的 UEBox 界面里选中 magpie 模型并完成一次对话；UEBox 在你手动编辑服务商后重写 `models.json` 时的表现（`normalizeProvider` 会保留 `shell` 密钥引用，理论上无影响）。
