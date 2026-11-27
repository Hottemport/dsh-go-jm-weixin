# 微信 JM · DSH Go 插件

在微信里给 bot 发 `jm <id>`，手机自动用 jmcomic 下载、合并成 PDF，存到手机共享目录。插件在 DSH Go 输入框上方提供「JM」胶囊和原生面板。

## 功能

- 胶囊「JM」→ 面板：运行状态、绑定账号、共享目录、最近 5 个 PDF、启动 / 停止 / 装依赖
- 引擎启动时自动拉起 sidecar（只在本机，5 秒后检查）
- 下载完成的 PDF 直接落在手机共享目录，不再上传到微信

## 前置条件

- 需要能在手机上跑 Python 的 DSH Go 主机（本机引擎）
- 微信升级到最新版，且「我 → 设置 → 插件」里能看到 **微信clawbot**
- 手机存储可写（`/sdcard`），否则共享目录会跳过

## 首次使用

1. 面板里点「装依赖」，装 Python 包（jmcomic / Pillow / pycryptodome / segno）
2. 绑定微信：在主机上运行 `python3 bot/send_weixin.py --login-server --port 18791`，用微信扫码
3. 面板里点「启动」，或重启引擎让它自动起来
4. 微信里给 bot 发 `jm <id>`

## 环境变量

| 变量 | 默认值 | 作用 |
|---|---|---|
| `JM_ROOT` | `~/JM_Downloads` | 漫画库目录（option.yml 也放这里） |
| `JM_SHARE_DIR` | `/sdcard/Download/DSH-JM-Download` | PDF 成品落到哪 |
| `JM_PYTHON` | `python3` | Python 解释器 |

## 风险

- 走的是微信 ilink bot 接口，属于非官方自动化，有账号风控风险，建议只用小号
- 凭证以明文存在 `~/.dsh/weixin/accounts/`，不要分享
- 同一个 bot 只能有一台机器常驻

## 许可

MIT
