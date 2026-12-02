# Mevion Webtool 交接说明

更新日期：2026-12-02
项目目录：`C:\Ddrive\Code\Mevion_Webtool`  
当前版本：`v2.2.1`
当前分支：`main`  
当前状态：v2.2.1 已在本地实现 Automatic 双模式，以及首页与 Daily Readings 的现场路径同步。离线包已重建，工作区改动尚未提交或发布到 GitHub Pages。

## v2.2.1 当前实现（2026-12-02）

- **Automatic** 标题右侧可切换「文件夹模式」和「Service Log 模式」。文件夹模式在工具区显示文件夹名称和更换路径、更新数据、清空数据三个按钮。浏览器提供的是授权文件夹名称。「清空数据」使用淡红色，仅清除文件夹模式的结果和浏览器缓存。
- 文件夹模式优先扫描近期日志，默认显示截至最新点检日的最近 30 天。支持目录授权时，IndexedDB 数据库 `mevion-daily-trends` 的 `folders` 存储区以 `selected-folder` 保存文件夹句柄和最近修改的至多 1,200 份文件摘要，缓存结构版本为 2。切换模式后仍可使用原缓存。浏览器不支持目录授权时，可临时导入文件夹。
- Service Log 模式支持点击或拖入一份 CSV，默认显示全部日期，导入结果保存在当前页面会话。两种模式共用每日 05:00 `SERVICE_PM` 解析、13 张趋势图和每日数值表，各自记住当前日期筛选。数值表横向滚动时固定日期列。
- Daily Readings 和首页的「新 TC Logs」共用 Tongji、CUCH、CJFH 路径配置和 `localStorage` 键 `mevion.home.tcLogSite`。切换同步更新两处的显示及复制内容，默认 Tongji。首页常用工具分组纵向排列，宽屏 TC Logs 工具每行三个，Daily 卡片沿用相同宽度。Automatic 的文件夹入口在工具页内。
- `npm run check` 通过 lint 和 175 项测试。浏览器验证了两处现场选择及复制、CSV 点击和拖放导入、日期列冻结、模式切换及刷新后的文件夹缓存命中。真实 Tongji Service Log 样本解析出 2023-09-06 至 2026-12-02 的 1,170 个点检日，79 个指标中有 78 个读到数值，Load Cell 3 全程为 `OFFLINE`。
- 当前离线包为 `downloads/TJH_Tool_v2.2.1_解压后使用.zip`，已核对包内更新文件与工作区一致。原始日志留在本机，离线包中无 CSV。下方带日期的旧版本记录保留当时的实现和验证状态。

## Automatic 工具界面（2026-11-25）

- Daily Trends 更名为 Automatic。首页与工具页的标题框共用原 IndexedDB 记录。首页可选择/更换文件夹，进入 Automatic 才扫描。工具页同一行提供更换路径、扫描更新和清除缓存。显示授权句柄提供的文件夹名称，浏览器不提供完整磁盘路径。
- 从 TCLogger 文件名识别现场与设备编号，同日期的数据按设备合并。缺少编号的 HALO 归在单独一组，避免补到已知设备。15 项指标一次显示在 9 张按单位分组的图上，鼠标指向图表可查看日期和数值，保留日期筛选与每日数值表。
- 移除 index.html 的 DOCTYPE 前误入字符。浏览器端使用合成的 Tongji/0013 和 CUCH/0021 日志及模拟的目录授权与存储，核对首页和工具页路径同步、九张图、设备切换及重复扫描缓存。正式首页正常打开。本地授权仍沿用原功能，测试夹具不进入离线包。

## Daily Trends 本地文件夹试用（2026-11-25）

- 首页及 TC Logs 菜单加入 Daily Trends。首次只读授权本地文件夹，获得授权时进入工具自动扫描文件夹顶层 CSV。权限过期时可查看已保存的点检结果，点击「扫描更新」可重新授权。无目录授权 API 时支持临时选文件夹导入。
- IndexedDB 保存授权句柄和至多 1200 份 CSV 的摘要。摘要只有文件名、大小、修改时间、日期、05:00 点检标记和数值。扫描通过文件名、大小及修改时间判定缓存命中。变化或新增文件重新解析，移除文件不计入新扫描。提供清除选定文件夹与缓存入口。
- 复用 Daily Readings 的 15 项点检指标、无表头 rollover 与 HALO 分列支持。分片在确认当日 05:00 点检标记后合并。图表默认显示截至最新点检日的 30 个日历日，可切换全部日期，缺测处断线。
- 18 份真实日志约 402 MB，得到 7 个点检日，与 Daily Readings 结果一致。摘要约 5 KB，第二次扫描命中 18 份缓存，CSV 内容读取次数为零。169 项自动测试通过。目录权限与实际网页显示尚未在浏览器内验证。版本保持 v2.1.4，已更新离线包。

## 首页现场路径选择 v2.1.4（2026-11-22）

- 新 TC Logs 行最右侧增加 Tongji / CUCH / CJFH 选择器。Tongji 路径为 /opt/mevion/apps/2.9.1R7_PRODUCTION/logs/，CUCH 为 /opt/mevion/apps/2.9.1R5_PRODUCTION/logs/，CJFH 为 /opt/mevion/apps/2.8.2R8_PRODUCTION/logs/。用户末尾 CHCU 视为前文 CUCH 的笔误，统一显示 CUCH。
- 第一次默认 Tongji；仅主动 change 时写入 localStorage 键 mevion.home.tcLogSite。重新打开同一来源页面读取最后选择，不涉及账号或服务器。GitHub Pages 与 file 离线版各自存储，不跨浏览器/电脑同步；浏览器阻止存储时仍能切换和复制，本次页面会话内记忆，未知保存值回退 Tongji。
- 选择后同步更新路径正文、悬停标题与复制内容；其他路径和 Notepad++ 文案保留。增加原生 select 的可访问名称；路径列表采用第四列放置现场选择，其他行留空列保持对齐。
- 首页更新内容为 v2.1.4 — 2026/11/22，原 v2.1.3 两条完整进入历史首项；同步 package/lock、下载链接及打包脚本。首页 data/content/CSS 缓存统一 20261122-1。
- 新增三项测试验证默认不写入、所有现场选择/复制/重开恢复、非法存储值和存储受限降级；167 项自动测试及 lint 通过。重建 v2.1.4 离线包。此次未做浏览器视觉验证，也未提交/推送或发布 GitHub Pages。

## Error Analyzer 日期排序（2026-11-18）

- 浏览器验证未完成：原 localhost:5500 服务未运行，临时预览服务仍无法由浏览器连接；本轮依据自动排序测试及 lint 验证，未声称真实日志 UI 验证。临时预览已停止，合成 CSV 留在系统临时目录，不进入离线包。

- Date 表头新增与 Type 一致的排序按钮与方向标识。默认日期正序，点击切换日期倒序/正序；日期倒序仅逆转日期分组，每天内部始终按事件起始时间从早到晚，跨午夜事件按开始日期归属。切换 Type 时立即进入 Type 正序，原 Type 正序/倒序/时间排序循环保留，筛选后沿用当前排序。
- 新增两项回归测试，覆盖无序输入、跨年/跨月、多天、跨午夜时间段、每日时间顺序、输入不被改写及 Type 分组；164 项自动测试及 lint 通过。Error Analyzer 缓存更新为 20261118-1，版本保持 v2.1.3，同步重建离线包。

## AA Loaded 细分与历史滚动条（2026-11-12）

- 用户 CUCH 11/6 三份 Bomgar 日志共 23 个事件，第 2/4/5/6/7/8/9 项均有后续 ERROR-46040。之前第 4/7/8/9 的第四条 Timeout 被三行预览隐藏；现在这七项 Type 统一 AA Timeout，Notes 为 Motion not idle（2/5/6/8/9）或 Unexpected sync（4/7）。依据为 ACM_SW 的直接流程消息及 WORKFLOW ERROR 状态，未将 Unexpected sync 误称 Sync timeout。
- 此前从 loaded 之前最后一条 IRQ 推断 B1/C2g/C1g 为唯一故障轴不可靠：每个流程事件实际有 9–16 条多轴 IRQ。现在直接位置偏差/Motor/Sync Timeout 证据仍优先；loaded 流程错误优先用 Motion Controller non-idle、Unexpected sync 或控制器错误状态，IRQ 序列留在展开详情，不据最后一条指认单轴，也不保留任意轴快照作为故障轴证据。Position mismatch / Motor timeout 的显式故障位图仍按原 17 轴规则处理。
- loaded 类型按证据回退：明确超时 → AA Timeout；流程消息但无超时 → AA Workflow；只有控制器失败 → AA Controller；只有 IRQ → AA Interrupt（Notes 指出 IRQ 轴或轴数，不写故障）；仅 loaded → AA Not loaded / Details unavailable。原始终止行保留，事件等级与时间不变。Timeout 与终止仍仅在同文件、12 秒内关联，根因证据在终止前 2 秒内，前一 AA 终止作为边界。
- loaded 预览优先直接流程消息、控制器 ERROR/INVALID 状态、ERROR-46040；无 Timeout 时保留原始终止行。展开保留多轴 IRQ、停止脉冲、联锁及原始 AA_SUBSYSTEM_LOADED。补充兼容 Autosync (...) treatment stopped 消息。
- 历史更新使用深色细滚动条、内容右侧留间距，保留滚轮与拖动，防止滚动穿透。首页 CSS 缓存 20261112-1，Error Analyzer JS 缓存 20261112-5；版本仍为 v2.1.3。
- 三份原始日志回放仍为 23 个事件，仅七项 loaded 改变；其他 16 个事件完整对象哈希一致。新增三个测试覆盖两类流程、连续多轴 IRQ、默认预览/展开、缺失证据及来源/时间/文件边界，162 项测试与 lint 通过；原始日志不进入仓库，重建 v2.1.3 离线包。
- 浏览器导入三份原始日志确认 23 条、七个 AA Timeout 和两类 Notes，预览直接显示 ERROR-46040；展开核对停止脉冲、多轴 IRQ 与原始终止行，控制台无错误。历史列表实际滚动到 scrollTop 67.6（可视高 275、内容高 343），深色细滚动条正常。截图保存在工作区外 visualization 目录 history-thin-scrollbar.png、aa-timeout-classification.png；离线包 31 个文件哈希均与源文件一致、无原始日志。

## RS Plate 故障摘要（2026-11-12）

- 用户 S250i-0014 11/5 两份日志的第 16、17 项保留为两组：19:02:09.630–10.275 的 Plate 2–18 欠压（51 条），与 19:02:46.289–47.174 的 Plate 1–18 ELMO 软件异常（18 条）。两组之间相隔约 36 秒，并有 OFFLINE → ONLINE 上线记录及 No motor fault 消息，不能只凭接近就断言同一错误。未扩大原有 30 秒的相邻消息分组合并窗口。
- Notes 改为故障类别 + 单个 Plate 编号或多个 Plate 数量。本例显示 RS undervoltage / 17 plates、RS ELMO exception / 18 plates；混合明确故障类别显示 RS plate faults。移除长编号列表与容易误解为事件次数的 × 消息数，原始消息数由展开按钮表示。
- 默认最多三条预览按去除 Plate 编号后的不同消息文本选取，保留不同错误码、故障原因及寄存器值。51 条欠压预览包含 ERROR-47014、47003、47006；ELMO 预览可见 0xe9 与 0xef。展开保留全部原文，不丢 Plate 编号；高亮 Plate、直接故障说明和寄存器数值，不解释未知寄存器含义。
- 两份原始日志回放仍为 23 个事件，仅两组 RS 的 Notes 改变；各组时间与原始消息完全保留，其他 21 个事件完整对象哈希一致。新增两项覆盖 51/18 条、多 Plate、寄存器预览、单 Plate 与缺失详情的测试；159 项测试与 lint 通过。JS 缓存 20261112-4，重建 v2.1.3 离线包。

## 首页更新内容（2026-11-12）

- 按用户文案将首页更新日期改为 2026/11/12，显示“兼容 HALO Logs”及“优化 AA 相关报错的检测与信息摘取，包括 CV”；原 2026/8/31 四条完整移入历史首项，其他历史记录保留。用户明确指定此次版本为 v2.1.3，同步首页、package/lock、下载链接及打包脚本，pages.js 缓存更新为 20261112-2，重建 v2.1.3 离线包；下方先前“保持 v2.1.2”的过程记录已由此版本决定覆盖。

## AA Calibration Verification 失败（2026-11-12）

- 新增 AA CV Fail（Warning）事件。识别 ACM_SW 的 Error with Calibration verification of / Failed CV of 轴详情、Some axes did not pass calibration verification 汇总及 CALIBRATION VERIFICATION FAILED 控制器状态。正常 Passed CV、completed、Reset interrupted、TC_SERVICE 的 CV Pass: 0 均不独立作为失败。
- CV 汇总位图明确为 0 = fail，与 Position mismatch / Motor timeout 的 1 = fault 相反；17 轴顺序仍为从右到左 A、B1、B2、C1a–C1g、C2a–C2g。允许多轴，缺失位图时使用直接失败轴名；仅有控制器失败时不猜轴。
- 默认展示失败轴/Node、Expected index position 或 Expected HS、Measured 或 Actual、汇总掩码及控制器错误状态。Notes 增加 Δ = 实测−期望（ct）；仅在原文有对应期望/实测时计算，不补造值。原文明示 CV tol. 才保留，不能拿其他叶片的 600 ct 当成 B2 的容差。completed 只代表流程结束，不推断恢复或通过。
- 同文件、首条失败后 30 秒内按一次流程收集；start/reset、新的同轴详情、结束后的新详情、重复汇总/控制器错误构成新事件边界。MCC 的 IL_AA_ERROR 仅在相邻 3 秒内作为展开上下文，单独出现不报 AA CV。跨文件或缺失证据时不强行拼接。
- 用户 CUCH 10/29 两份日志回放：原 14 条事件完整对象哈希全部不变，新增 4 次 B2（Node 3）CV 失败，TC 时间 10:22:27.169 / 10:33:55.453 / 10:36:13.771 / 15:23:37.468。期望均为 30130 ct，实测为 30175 / 30177 / 30183 / 30185 ct，偏差 +45 / +47 / +53 / +55 ct；汇总 1|1111|1111|1111|1011 与 B2 一致。日志未给出该 B2 检查容差，不推断机械根因或调整方式。原始日志不进入仓库。
- 新增 8 项测试：成功/复位不误报、详情/掩码/控制器单独缺失、多轴及显式容差、全部 17 个 CV 零位、重复尝试、文件/时间/来源边界、HALO 分列等价；157 项测试及 lint 通过。JS 缓存更新为 20261112-3，离线包保持 v2.1.2。
- 浏览器实际导入两份 E 盘原始日志，识别 18 个事件（Warning 11、Service 7），按 Type 分组可见 4 次 B2 CV Fail 及各自偏差；首条展开显示 IL_AA_ERROR 上下文，控制台无错误。截图位于工作区外 visualization 目录 aa-cv-result.png。

## HALO 日期/时间分列兼容（2026-11-12）

- 用户提供 CUCH 11/6 两份 Bomgar rollover 与全天 HALO CSV。HALO 表头为 TC Date、TC Timestamp、…、MCC Date、MCC Timestamp；其中 TC Timestamp 只有时分秒。先前仅兼容 TC Timestamp / TC Datetime 单列完整时间，导致时间范围为空、AA 证据与 Timeout 无法关联。
- Error Analyzer 读取每条记录时统一拼接 TC Date + TC Timestamp，同时保留已有完整时间格式；不使用 MCC 日期或文件名补日期。缺失 TC Date 的纯时间输入明确报错，避免再次产生无法关联的结果。
- 真实 HALO 464925 条逻辑记录，范围 2026-11-06 00:00:00.440–23:59:59.821；修复前 83 条未正确关联的显示项合并为 28 个事件，含 18 个 AA 事件。与独立转换为完整 TC Datetime 后的等价输入完整结果一致；两份 Bomgar 的 5 个事件完整对象哈希均与修复前一致，4 个重叠 AA 事件的时间、轴名与消息也与 HALO 一致。原始日志不进入仓库。
- 新增 4 项测试：分列/完整时间等价、跨午夜和无序记录、重排列与跨日期相同时钟值、完整时间不重复拼接、缺少 TC Date 不借用 MCC Date。149 项测试与 lint 通过。
- 浏览器验证时 E 盘已不可访问，原文件导入返回文件找不到；该情况与先前的日期解析错误不同。改用同表头的合成 AA 样本核对完整日期、C1g 故障位/轴快照及 ERROR-46040 合并展示，已通过；截图保存在工作区外的 visualization 目录。真实文件的脚本回放在 E 盘失联前已完成。
- 此次时间格式兼容仅修改 Error Analyzer；其余工具仍使用原有时间解析器。JS 缓存更新为 20261112-2，重建 v2.1.2 离线包。

## AA 证据提取优化（2026-11-12，保持 v2.1.2）

- 用户要求采用通用日志规则，不能硬编码日期、轴名或只修复三个样例。故障掩码按从右到左 A、B1、B2、C1a–C1g、C2a–C2g 解码；多个置位轴分别提取对应 Node 的位置快照。move seq 和 overshoot seq 不作为故障轴依据。
- 兼容 Position mismatch 的 err./curr. 和 Motor timeout 的 target/actual 两种轴快照。AA_POSITION_MISMATCH、AA_SUBSYSTEM_LOADED 均关联附近实际故障；无最终终止行时，ERROR-46040 也能关联故障掩码及轴快照。loaded 本身不代表 Sync timeout，只有找到该直接消息才如此命名；其他 ACM ERROR/INVALID 状态保留实际 error type。
- 终止行向前 2 秒、独立 ERROR-46040 向前 12 秒，同文件关联；前一 AA 终止构成边界，旧轴快照、其他来源及已消费证据不串用。不保证缺失日志或跨 rollover 分隔的证据能补齐。
- Sync timeout 默认展示直接超时、ACM 错误状态和最终终止三行；停止脉冲、loaded 联锁状态及此前 RF 消息展开查看。RF 行明确标为上下文，不把时间先后当作硬件根因证明。没有故障掩码时不猜轴。
- 三份用户提供的 5 月日志回放：5/12 B1 Pos Mismatch 全字段保持不变；5/14 12:31:48.507 补出 C2g Motor Timeout（target -300、actual -874）；5/18 12:31:15.410 补出 AA Sync Timeout（直接超时 12:31:14.846、停止脉冲 1/2720）。各文件事件数仍为 6/11/2，仅后两条目标事件改变，其余事件完整对象哈希一致。原始日志未复制入仓库。
- 新增 13 项回归测试，包含全部 17 个轴、多个轴置位、零掩码、独立 Timeout、不同故障的 loaded、相邻事件及来源/时间/文件边界；145 项测试与 lint 通过。浏览器三份真实日志合并显示 19 条事件，已核对三条 AA 结果及展开消息，无控制台错误。
- 更新 Error Analyzer JS/CSS 缓存版本，长 Type 标签允许换行，避免 AA_SUBSYSTEM_LOADED 覆盖 Notes；重建 v2.1.2 离线包。无 Git 提交或线上发布。

## 基础维护 v2.1.2（2026-08-31）

- 修复 TIC 温压、SM Layer Shift、Patient Counter 对无表头 rollover 日志的整份漏读；保留首条数据，兼容带表头、列重排、BOM 与流式读取。
- 三个工具遇到不符合 TCLogger 格式的 CSV 会明确报错，不再静默给出零结果。
- 六个工具均阻止旧分析更新新任务的结果、进度或错误提示；四个 TC Logs 工具还检查共享文件是否已被其他工具替换。
- 新增 44 项回归测试，共 92 项通过；更新首页版本信息、脚本缓存版本及 v2.1.2 离线包。
- 验证边界：使用合成日志与受控异步测试，未回放真实现场日志；Browser 的 URL 安全策略阻止 file:// 导航，本轮未完成实际浏览器全流程验证。
- 本轮没有新增 gTwist 规则，也没有改动原有错误事件识别和图表计算公式。下方 gTwist 是上次留下的需求记录，不代表用户此次已要求继续实现。

## Kuka 合并优化 v2.1.3（2026-08-31）

- 用户提供当天两份 rollover 日志并指出 Kuka 的四行应按一个锁存周期统计。
- 改为按状态顺序合并：优先 LATCHED → UN-LATCHED，中途 satisfied/unsatisfied 不拆分；跨文件、超过十分钟和仅有锁存边界均可配对。同时间戳的解除并立即重新锁存仍视为一次未成功恢复。
- 两个完整锁存周期保持独立；无锁存边界时保留 unsatisfied/satisfied 回退；再次掉线后不再用之前的 satisfied 作为结束时间。
- 真实日志回放：事件 12 → 9；Kuka 合并为 17:38:09.664–17:39:53.914 一条，其余 8 条事件逐字段对比不变。
- CIG Collision 原规则未改：Nozzle Collision Detected 与同文件随后 1 秒内的 UNKNOWN_TERMINATION 配对。当天 5 条原始碰撞提示，其中 08:23:28.279、08:28:45.783 两条形成已识别事件；另外三条没有符合条件的配对，当前仅作支持证据，不独立展示。
- 验证：99 项测试通过；用户提供的 http://127.0.0.1:5500/index.html 可正常访问，已用合成 CSV 在实际浏览器确认一行 Kuka、正确时间范围及两条边界消息。两份真实日志在本机通过脚本回放，未复制入仓库。
- 已更新 v2.1.3 首页、缓存版本及离线包；gTwist 仍未实现。

## HALO 与 Patient Counter v2.1.4（2026-08-31）

- 四个 TC Logs 工具支持 HALO 的 TC Datetime 列；不使用 MCC Datetime 替代本地 TC 时间。Error Analyzer 合并 Extra Text 与 Code Line 以保留来源行号。
- 共用 CSV 逻辑记录读取器支持多行 message、引号转义与跨流式数据块读取。Patient Counter 仅收集候选消息，跨文件按 TC 时间排序后解析病人上下文；剂量文件路径中的明确 ID 优先于旧上下文，非数字 ID 不继续污染上一病人的射野。
- Error Analyzer 日志范围取实际记录最小/最大 TC 时间，排除设备未初始化时的 1970-01-01 占位时间；不把多行 message 中的文本当成额外记录。
- Patient Counter 起止时间合并为一列；跨日保留日期，悬停显示完整时间。在射野右侧增加治疗野数：不同原始 Beam >= 2 去重计数，排除原始 Beam 1（Setup）；没有射野显示 -，仅 Setup 显示 0。
- 下一页右侧增加「提取逻辑」按钮；居中 dialog 对照实际 message 解释 ID、Fraction、NEW、起止时间、耗时、射野、治疗野数、来源及限制，支持关闭、Esc 与背景关闭。
- 本次提供的 HALO 文件共 122609 条，含 2884 条多行 message、691 处时间逆序，范围 00:04–13:09；解析 15 人、2 个 Frac 1、3 个报错事件。两份原始日志仍为 26 人、4 个 Frac 1、9 个报错事件；26 人的已有次数、起止时间、耗时、来源均与原逻辑逐项一致。
- HALO 与转换为常规列名并按时间排序后的等价输入对照，四工具数据结果一致（忽略 SM Layer Shift 随机 UI rowId）。114 项自动测试通过；浏览器合成 HALO 样例验证 31 人分页、时间合并、Setup 计数与弹窗布局/关闭，无控制台错误。
- 重要限制：人数包括仅打开计划的数字 ID；NEW 仅代表记录出现 Frac 1。射野数为日志中观察到的不同野，不是计划总野数或完成照射证明。耗时为每个 ID/Fraction 的活动时间区间求和，包含等待、中断和 Setup。跨日期同编号 Fraction 仍合并。
- 已更新 v2.1.4 离线包，原始日志不进入仓库。gTwist 仍未实现。

## Patient Counter 统计与布局 v2.1.5（2026-08-31）

- Frac1 备注从分页工具栏移到病人表格右下角，随当前页列表滚动，不使用 fixed/sticky。右侧新增日期/总治疗野数两列表格：第一行全部合计，之后按 TC 日期升序；跨年时显示年份避免歧义。
- 每个病人保留 beamsByDate，按 Patient ID + TC 日期 + 原始 Beam 编号去重。排除 Setup；同一病人不同日期的同编号野分别计数。行内治疗野数改为每日计数之和，使行合计、每日合计、全部合计一致；射野列仍为编号去重列表。
- 日归属使用消息本身的 TC 时间，不使用文件名、MCC 时间或病人首次开始时间。跨午夜同编号消息分别归入各自日期；只观察到 Setup/未识别到野的病人活动日期显示 0，不能据此证明没有治疗。弹窗说明已同步。
- 真实日志本机回放：两份常规日志仍为 26 人/4 个 Frac1，8月31日合计 83 野；HALO 仍为 15 人/2 个 Frac1，合计 41 野（文件只到13:09）。原始日志未复制入仓库。
- 117 项测试通过，新增 3+5=8、跨月/跨年同病人、重复导入、Setup-only、超过一页的汇总测试。合成 HALO 浏览器验证 31 人分页总数不变、长列表底部备注、单行末页布局，无控制台错误。
- 更新首页、缓存版本与 v2.1.5 离线包；其余工具逻辑未改。

## HALO 缺失日志与上下文修复 v2.1.6（2026-08-31）

- 用户指出同一上午的 Patient Counter 行也不一致。前次只解释 HALO 截止13:09并不充分：原文件确实缺少上午部分计划打开、射野、结束记录，同时代码有上下文串用问题。
- 已核实 HALO 中没有 07:47:17 的第三位病人 BDI 计划打开，以及多个 Beam 消息/剂量路径；第三位病人只剩原始 Beam4 的剂量记录，不能凭空补出另外三个治疗野。
- 先索引明确 Treatment Record UID → Patient ID，再应用 Treatment UID / Beam / Fraction；No setup images to send for PatientID (...) 作为额外明确上下文。未知新 UID 不继承旧病人，修复11:13 Frac14串入上一位病人导致 Frac9,14 的问题。
- 缺少 BDI 打开消息时，从明确剂量路径 SESSION_YYYYMMDDhhmmss 推定开始时间；校验日期和非未来时间，显示≈与悬停说明，精度到秒。不能作为原始计划打开消息使用；结束和缺失射野不伪造。
- HALO 第3/8/12位病人开始由08:06/09:49/11:16修正为约07:47/09:38/11:03；第11位 Frac9,14修正为Frac9，但11:01结束消息缺失，仍显示最后可见的10:56。HALO仍为15人/41野。
- 页面新增缺少计划打开/最终Treatment Record的提示，提取逻辑同步说明。此提示是已知缺失迹象，不保证其他行完整。
- 两份常规日志26人的ID、Frac、射野、开始/结束、耗时、来源、治疗野数与修改前逐项一致（83野）。122项测试通过；浏览器用匿名合成缺失日志确认归属、≈时间、警示，无控制台错误。更新v2.1.6离线包。

## 1. 项目用途

### v2.1.2 记录边界提示澄清（2026-08-31）

- 两份 Bomgar 日志原提示涉及第26行、Patient ID 60019329483、Frac4。计划打开17:35:30.581存在；最后剂量记录17:48:53.560，17:48:56.421/17:49:00.456继续选择原始Beam3，文件17:50截止。导入范围未找到绑定该病人的最终 Treatment Record 消息，不能据此认定Bomgar日志丢失或治疗异常，应核对后续时间段日志。
- 将笼统警告改为默认展开、可折叠的逐病人原因列表，显示行号、ID、Frac；仅对真正推定开始时间的病人提及≈。最终记录判断使用实际Treatment Record时间，不再仅看来源标签，避免同时间剂量消息覆盖来源造成误报。
- 124项测试通过；真实日志仍26人83野，仅第26行提示未识别到最终Treatment Record。版本保持2.1.2，更新脚本缓存与离线包；本次未发布线上GitHub Pages。

### v2.1.2 治疗证据与时段修正（2026-09-02）

- 用户提供三份9月1日 Bomgar TCLogger，指出 Patient ID 60019819707 实际未治疗，但旧结果显示 Frac1、Setup/1/2、2野、17:56–20:50（174.3分钟）。
- 日志核实：该 ID 多次打开计划并存在 Setup、选野及最终 Treatment Record 消息；20:45/20:47选择原始Beam3/Beam2，但三份日志中完全没有该 ID 的 `Saving dosimetry record at .../Beam_N/...Frac1.csv`。旧逻辑错误地将选野消息当作已治疗射野。
- 根据用户与同事最终确认，列表只保留至少有一个原始Beam>=2明确剂量记录的病人；定位、复位、纯Setup、计划打开或只选野但未见出束的病人整行不显示。
- 「治疗射野」只显示明确剂量落盘的原始Beam>=2，并使用粗体深色；原始Beam1（Setup）及只打开/选择但未落盘的野不显示。治疗人数、治疗Frac/NEW、行内治疗野数和右侧日/总统计均采用相同证据口径，同日同病人同Beam去重。
- 治疗时段改按 Treatment UID（缺失时按剂量路径 SESSION）区分，并仅汇总有治疗野剂量证据的时段，避免同一病人多次独立 Frac1 操作被合并成一大段。
- 三份真实日志本机回放：确认治疗37人、治疗Frac1为1人、9月1日治疗野合计122；60019819707无治疗野剂量记录，因此不显示。最长有效治疗耗时为42.8分钟，不再出现174.3分钟。原始日志未复制入仓库。
- 首页和提取逻辑说明已同步，Patient Counter JS缓存版本更新为20260902-4；127项测试通过，包含定位/复位过滤、选野但未落盘、已治疗病人夹带未治疗选野、同Frac多时段等回归边界。

这是给现场工程师使用的内部离线网页工具，主要分析 TCLogger 和 Daily Treatment Record。

- 纯前端静态网页，不需要服务器。
- 日志在浏览器本机处理。Automatic 文件夹模式在浏览器保存目录授权句柄和解析摘要。
- `index.html` 是主入口；同事可直接双击 `双击打开工具.html`。
- 离线分发包：`downloads/TJH_Tool_v2.2.1_解压后使用.zip`。
- 工具是辅助分析用途，正式判断仍以公司系统、文档和流程为准。

## 2. 当前已有工具

### TC Logs

- **Error Analyzer**：整理 TC Log 报错、异常终止和相关上下文。
- **SM Layer Shift**：Layer Shift、Offset 计算与可视化。
- **Patient Counter**：查看当天已治疗人数。
- **TIC Temp & Pressure**：绘制 TICs 温度、气压趋势。
- **Daily Readings**：从 TCLogger、HALO 或 Service Log 提取每日 05:00 点检数据。
- **Automatic**：从本地 TC Logs 文件夹或单份 Service Log CSV 生成每日点检趋势和数值表。

### Daily

- **TIC Sweep Analyzer**：TIC Sweep 可视化分析。
- **No Scanning Analyzer**：按天汇总 No Scanning Treatment Record，绘制 Position 与 Sigma 趋势。

首页还包含 Bomgar 路径、Notepad++ 搜索词和复制按钮。

## 3. 代码位置

- `index.html`：页面入口、CSS/JS 引用和下载链接。
- `data/pages.js`：菜单、首页文字和各工具页面定义。
- `js/content.js`：主页渲染、现场选择与复制、Automatic 模式选择框。现场路径配置 `tcLogSitePaths` 位于 `data/pages.js`。
- `data/interlocks.js`：37022R13 联锁名称及 SAF19-JA4 描述。
- `js/page-modules/error-analyzer-tool.js`：Error Analyzer 的主要识别、合并、折叠和渲染逻辑。
- `js/page-modules/no-scanning-tool.js`：No Scanning 解析、平均值和图表。
- `js/page-modules/daily-readings-tool.js`：05:00 点检快照的共用解析和 Daily Readings 界面。
- `js/page-modules/daily-trends-tool.js`：Automatic 的数据导入、文件夹缓存、图表和每日数值表。样式位于 `css/tool-daily-trends.css`。
- `js/csv-utils.js`：共用 CSV 解析逻辑。
- `css/tool-*.css`：各工具样式。
- `tests/error-analyzer.test.mjs`：Error Analyzer 回归测试。
- `tests/no-scanning.test.mjs`：No Scanning 回归测试。
- `tests/daily-readings.test.mjs`、`tests/home-site-path.test.mjs`：点检解析、Automatic 扫描与绘图，以及首页现场路径回归测试。
- `tools/replay-error-analyzer.mjs`：用真实日志回放 Error Analyzer。
- `tools/build-offline-zip.ps1`：重建离线压缩包。

## 4. Error Analyzer 当前能力

目前已完成的重点包括：

- 批量读取大量 TCLogger 文件，支持带表头及 rollover 无表头文件。
- 未归纳的 `ERROR-xxxx` 会使用原始错误码显示。
- Clinical / Warning / Service 分类、Type 精确筛选和统计弹窗。
- 结合上下文合并同一事件，并显示时间范围。
- 剂量类事件区分 `DOS X`、`DOS Y` 或两者。
- 已处理 dPos、dCompare、dCharge、dSize、dShift、dTime、Range Shifter CV、AA position 等。
- Beam key、SM Cooling、TIC Temp、TIC Pressure、Heap Free 等连续重复信息可折叠计数。
- Kuka Offline 可用 LATCHED / UN-LATCHED，也可用 UNSATISFIED / SATISFIED 补齐边界。
- Range Shifter 多板 CV fail 和 plate motor fault 可合并。
- 关键数值会加粗。

相关逻辑已经比较复杂。新增规则时应优先复用现有的“候选筛选 → 识别 → 合并/折叠 → 渲染”流程，并补回归测试，避免只在 UI 层临时修补。

## 5. 当前尚未完成：gTwist

上次（2026-07-24）提出的需求仍未写入代码：

> 检查 2026-07-24 11:43 前后的 gTwist，并把这一事件显示在 Error Analyzer。

日志文件：

- `D:\Log\TCLogger.csv`
- `D:\Log\TONGJI-S250i-0013-TCLogger.2026-07-24_11-41-58.csv`

已经查到的时间线：

1. 真正触发发生在 **11:36:10**，不是 11:43：
   - `GO: Ctrl: Twist Exceeded. -6.2459.`
   - `IL_GANTRY_TWIST became LATCHED. (Type 2)`
   - `PERMIT_BEAM_PREP ... NOT PERMITTED due to IL_GANTRY_TWIST becoming UNSATISFIED.`
   - `PERMIT_DOWN_WARMUP ... NOT PERMITTED due to IL_GANTRY_TWIST becoming UNSATISFIED.`
2. **11:43:19** 左右执行 Gantry Outer reset，随后设备短暂 OFFLINE / ONLINE。
3. **11:43:44.957**：
   - `IL_GANTRY_TWIST became UN-LATCHED`

初步判断：这是一个跨两个 rollover 文件的事件。11:43 更像重置及恢复时间，不是新的 gTwist 触发。

建议在 Error Analyzer 中合并为一条 Warning：

- Type：`gTwist`
- Notes：`Gantry twist`
- 时间：`11:36:10.809` 至 `11:43:44.957`
- 默认展示三条核心信息：
  1. Twist Exceeded 数值
  2. IL_GANTRY_TWIST LATCHED
  3. IL_GANTRY_TWIST UN-LATCHED

Outer Gantry reset、OFFLINE、ONLINE 可作为分析依据，但不一定需要全部塞入默认 Message Text。实现前应再次核对真实日志和 `data/interlocks.js`。

## 6. 如继续 gTwist，建议的操作顺序

1. 先读本文件，但不要完全依赖交接结论，仍需检查真实代码和日志。
2. 在 `error-analyzer-tool.js` 中搜索现有 Kuka、TIC、RS fault 的跨行/跨文件合并模式。
3. 将 `Twist Exceeded` 和 `IL_GANTRY_TWIST` 加入快速候选筛选及识别逻辑。
4. 合并 LATCHED 与 UN-LATCHED，确保可以跨两个日志文件。
5. 在 `tests/error-analyzer.test.mjs` 添加跨文件 gTwist 回归测试。
6. 用两份真实日志回放，确认只生成一条 gTwist 事件。
7. 执行：

```powershell
npm run check
npm run build:zip
```

8. 如修改了 JS/CSS 引用，记得更新 `index.html` 中对应的 `?v=` 缓存版本。

## 7. 开发注意事项

- 所有文件按 UTF-8 保存。旧版 Windows PowerShell 控制台有时会把中文显示成乱码，不代表源文件损坏；不要用可能改变编码的 shell 写文件。
- 本项目已经有自动测试，新增识别规则必须避免破坏旧日志结果。
- 用户偏好直接、清楚、紧凑的 UI；图表通常参考 MATLAB/Excel 风格。
- 用户会提供真实日志和截图进行逐步迭代，目前没有已知的大型恶性 bug。
- 修改完成后应同时重建离线 zip，否则下载包不会包含最新代码。
