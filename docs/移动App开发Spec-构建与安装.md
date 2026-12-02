# British Flow Through 移动 App 开发 Spec：构建、签名与安装

**文档状态**：Draft 1.0（实现前基线）  
**编写日期**：2026-12-02（Asia/Shanghai）  
**适用范围**：安卓手机、安卓平板、iPhone、iPad 的私有分发和日常使用。  
**分发决策**：不提交任何应用商店，面向项目成员、测试用户和经授权的个人设备安装。  
**相关文档**：[主 Spec](移动App开发Spec.md)、[数据与接口附录](移动App开发Spec-数据与接口.md)、[任务与验收附录](移动App开发Spec-任务与验收.md)、[可行性评估](移动App可行性评估.md)。

本文只规定移动工程如何产出可安装、可更新、可回滚的客户端，以及用户如何获得和维护安装包。背词离线数据协议、接口字段和产品功能由主 Spec 与数据接口 Spec 规定；本文中的“可以安装”不等于功能已经实现，也不等于安装包已经生成。

## 1. 目标与硬约束

### 1.1 目标

交付一套真正运行在设备本地的 App：首次打开使用安装包内的 React 页面，学习数据通过 HTTPS 访问现有服务。A 联网版必须具有可靠的单词发音，原生 TTS 或经验证的音频方案在该阶段完成；B 日常使用版增加离线词包、完整离线发音、学习事件队列、续学和系统提醒。安卓用户得到可直接安装的签名 APK；iOS 用户得到符合设备和签名条件的安装方式。

目标设备如下：

| 类别 | 目标 |
|---|---|
| Android 手机 | 主流 ARM64 实机，触屏、竖屏优先，横屏可用 |
| Android 平板 | 竖屏、横屏和窄分屏；与手机共用 Android 工程 |
| iPhone | 触屏、刘海/灵动岛和底部手势区 |
| iPad | 竖屏、横屏和分屏；与 iPhone 共用 iOS 工程 |

### 1.2 约束和明确排除项

1. **不上架商店不等于免签名。** Android 仍要使用 debug 或 release 签名；面向用户交付时必须是 release 签名 APK。iOS 仍需 Apple 的开发签名或 Ad Hoc 分发签名，不能把任意 IPA 当成永久可安装文件。
2. **不使用企业签名、共享证书、越狱或绕过验证方案。** 不购买来路不明的企业证书，不把个人证书上传到公共下载站，不在设备上安装未知描述文件。
3. **不以远程网址套壳作为正式实现。** Capacitor 应把构建后的 Web 资源放入安装包；API 是远程 HTTPS 服务。远程地址只作为开发调试或临时降级，不作为交付物。
4. **不做静默热更新。** App 页面资源随安装包版本发布，用户明确安装新版本；服务器可做向后兼容和功能开关，但不能通过服务器偷偷替换签名包内的 JavaScript。
5. **不把商店支付作为首期依赖。** 没有商店分发时不做 StoreKit、Google Play Billing 或商店审核材料。现有网站付费能力是否能在私有 App 中使用，由支付和安全设计另行确认；不能把支付网页凭据写入包内。
6. **不承诺一次安装永久有效。** Android 的安装有效性取决于签名和设备设置；iOS 的有效期取决于嵌入的 provisioning profile、签名证书和设备登记状态。

### 1.3 包名和环境

开发阶段暂定：

```text
正式/内测主包：com.bft.learning
隔离测试包：  com.bft.learning.staging
显示名称：    British Flow Through
```

`com.bft.learning` 是当前工程的技术占位符，不是商标归属声明。正式包一旦有用户数据，后续升级必须保持同一 appId/bundle identifier 并使用兼容签名；改变它会被系统视为另一个 App，无法覆盖升级，原生本地数据也不会自动迁移。staging 使用不同 ID，严禁把 staging 数据源、密钥或安装包误发给正式用户。

## 2. 当前仓库基线和需要新增的工程

当前仓库是 pnpm workspace，Web 包使用 React 18、Vite 5、TypeScript 和 Tailwind；根脚本目前只有 `pnpm build`、`pnpm typecheck` 等 Web/服务端脚本，未发现 Capacitor 依赖、`web/android/`、`web/ios/` 原生工程或 `web/capacitor.config.ts`。因此本 Spec 中带“**拟新增**”的命令不能直接执行，必须在实现任务中落地并锁定版本。

现有 Web 构建入口是 `web/vite.config.ts` 的 `dist`，前端请求目前使用相对 `/api` 路径。移动工程第一阶段必须同时完成：

- 将 Web 构建输出同步到 Capacitor `webDir`；
- 把 API 根地址改成可配置的 HTTPS 地址，开发、staging、production 分离；
- 明确移动端认证方式。原生 App 不应假设本地 WebView 源可以稳定持有网站 HttpOnly Cookie；移动流程应使用短期 access token 加原生安全存储的 refresh 凭据，具体字段由数据接口 Spec 定义；
- 添加 Android、iOS 原生工程和必要的权限/图标/启动屏配置；
- 将网站 Service Worker 更新逻辑与原生 App 资源版本隔离；原生包不依赖线上 `sw.js` 才能启动。

### 2.1 拟新增依赖与命令

以下只是目标接口。M0 先核对 Capacitor 稳定发布和所有必需插件，再把具体版本写入 lockfile 和构建清单。配置统一放在 `web/capacitor.config.ts`，`webDir: 'dist'`，生成 `web/android/`、`web/ios/`；所有 CLI 命令从 `web` 执行，不能一部分在根目录、一部分在 `web` 生成两套工程：

```powershell
# 目标初始化命令（拟新增，当前仓库尚不存在）
pnpm -C web add --save-exact @capacitor/core@<M0固定版本> @capacitor/android@<M0固定版本> @capacitor/ios@<M0固定版本>
pnpm -C web add --save-exact @capacitor/app@<固定版本> @capacitor/device@<固定版本> @capacitor/network@<固定版本>
pnpm -C web add -D --save-exact @capacitor/cli@<M0固定版本>
pnpm -C web exec cap init "British Flow Through" "com.bft.learning" --web-dir dist
pnpm -C web exec cap add android
pnpm -C web exec cap add ios
```

`<固定版本>` 是文档占位符，不能直接粘贴运行，也不能替换成不加版本的 `latest`。如果采用原生安全存储、TTS、录音、本地通知或原生 HTTP 插件，应把每个插件、版本、权限、维护状态和替代方案登记到 M0 依赖清单，不能只在代码中隐式安装。refresh token 不应放普通 Preferences，需选用支持 Keychain/Keystore 的安全存储实现。原生 HTTPAdapter 只发送移动认证 JSON/Bearer，不带网站 Cookie。

建议在根 `package.json` 中逐步新增以下脚本，脚本正式落地前标记为 TODO，避免让文档命令看起来已经存在：

```json
{
  "scripts": {
    "mobile:web:build": "node scripts/mobile/build-web.mjs",
    "mobile:sync": "pnpm mobile:web:build && pnpm -C web exec cap sync",
    "mobile:android:open": "pnpm -C web exec cap open android",
    "mobile:ios:open": "pnpm -C web exec cap open ios",
    "mobile:android:debug": "pnpm mobile:sync && pnpm -C web exec cap run android",
    "mobile:android:release": "pnpm mobile:sync && <固定的签名构建命令>",
    "mobile:ios:debug": "pnpm mobile:sync && pnpm -C web exec cap run ios",
    "mobile:release:manifest": "<生成构建元数据和 SHA-256>"
  }
}
```

`scripts/mobile/build-web.mjs` 是**拟新增、当前不存在**的受控脚本路径：它必须校验环境、显式注入 `VITE_APP_TARGET=native` 和批准的移动公开配置，再调用 Web 类型检查与生产构建；不能仅把 `pnpm -C web build` 改名后假定配置已经注入。上表是脚本合同，不是已实现命令。`<固定的签名构建命令>` 应在 CI 或受控脚本中读取签名配置，禁止把密钥密码、`.keystore`、`.p12`、证书私钥提交 Git。`pnpm mobile:sync` 必须先成功完成 Web 类型检查和生产构建，任何构建失败都不得继续同步原生工程。

## 3. 环境矩阵与版本策略

### 3.1 通用环境

| 项目 | 要求 |
|---|---|
| Node/pnpm | 当前 `package.json` 没有 `engines`/`packageManager` 锁定；M0 必须按选定 Capacitor/插件要求补齐，构建机统一 Node 和 pnpm 版本 |
| Java/Gradle | 由选定 Capacitor/Android Gradle Plugin 版本的官方兼容矩阵决定；实现时记录实际 JDK 和 Gradle 版本，不凭经验强行指定 |
| Android SDK | 安装项目实际需要的 platform、build-tools、platform-tools 和 emulator；`compileSdk`/`targetSdk` 以依赖兼容性和目标设备策略确定并锁定 |
| macOS/Xcode | iOS 构建必须在 Apple 硬件或合规 macOS 云构建环境中进行；Xcode、iOS SDK 和 Capacitor 版本须按官方支持矩阵配套 |
| 网络 | 构建机和设备访问 HTTPS API；开发环境可用局域网地址，但 release 配置禁止明文 HTTP |

产品候选最低系统为 Android 10（API 29）和 iOS/iPadOS 16，但这只是计划目标，尚未证明支持。最终最低版本取“候选产品目标、选定 Capacitor major 和所有必需插件最低版本”中的最大值，M0 在官方支持矩阵和真机 smoke 通过后冻结；不为旧系统盲目降级 SDK。

当前不锁定具体 Capacitor major 或工具链版本，M0 按官方稳定版支持矩阵、插件兼容性和目标真机 smoke 冻结。落地时由负责开发者在 `release-manifest.json` 写明 Node、pnpm、Capacitor CLI/Core、JDK、Gradle、Android SDK、Xcode、iOS SDK、操作系统和构建时间，并让 CI/本地构建检查一致性。

### 3.2 Windows Android 环境

Windows 可完成前端开发、Android 模拟器和实机 APK 构建。安装 Android Studio/SDK 时需要配置 `ANDROID_HOME` 或官方推荐的 SDK 变量、`adb` 在 PATH 中可用，以及与项目 Gradle 兼容的 JDK。验收命令至少包括：

```powershell
node --version
pnpm --version
pnpm -C web exec cap doctor
adb version
adb devices
```

`cap doctor` 的建议不能直接视为错误；应记录警告并判断是否影响实际构建。每台实机首次安装 release APK 前启用“允许安装未知来源”或使用 ADB；测试结束后关闭该权限。使用 Android Studio 安装的模拟器只证明启动和布局，不替代至少一台真实手机、一台真实平板的网络、后台和语音验证。Android 安装来源、开发者验证和托管设备策略可能随地区/设备变化，私发 APK 前按目标设备核验，不承诺所有地区和设备都无需额外设置。

### 3.3 macOS/iOS 环境

iOS 的本地构建、签名和安装需要 macOS/Xcode。Windows 可以继续修改 React 和共享代码，但不能独立完成 iOS 的最终签名产物。没有 Mac 时，可使用可信的 macOS 云构建；私钥、`.p12`、provisioning profile 和 API 密钥应通过构建服务的秘密存储传递，构建日志不得打印。

实现时先在 Xcode 中选择当前支持的 iOS Deployment Target，再反向写入 Capacitor 和项目文档。不要因为某个设备能安装就把更低系统版本宣称为支持版本。至少建立一个物理 iPhone 和一个物理 iPad 的签名安装路径；模拟器的 `.app` 不能交付给用户。

## 4. Android 构建、签名和私有安装

### 4.1 产物层级

Android 交付分三类：

1. **Debug APK**：仅开发者本地调试，使用 debug keystore，不得发给正式测试人员，也不得作为升级基线。
2. **Staging release APK**：使用独立 staging applicationId 和 staging API，供 QA/内部试用。
3. **Production release APK**：使用 `com.bft.learning` 和正式 release keystore，供已授权用户安装。即使不上 Google Play，也必须使用 release 签名。

私有分发可选择 USB/ADB、受控文件传递或 HTTPS 安装站；建设安装站是可选方式，不是用户硬需求。交付信息至少包含版本号、发布时间、适用系统、文件大小、SHA-256 和变更说明。若采用下载站，链接应可撤销或需登录。APK 的 SHA-256 只能帮助验证文件完整性，**不是签名**；用户不应把“hash 一致”理解为证书可信。安装包必须由 Android 系统验证签名，后续升级也必须由同一签名密钥签出。

### 4.2 密钥管理

首次创建 release keystore 后，记录 alias、证书 SHA-256 指纹和备份位置；密码只进入本地密码管理器或 CI Secret，不写 `.env`、脚本参数、日志和文档。keystore 至少保留两份加密离线备份，恢复演练在首次发布前完成。丢失 release keystore 会导致现有用户无法覆盖升级，只能换 applicationId 重新安装并迁移登录数据。

不要把整个 `android/app/build/outputs`、未签名中间产物或 debug keystore 上传安装站。CI 只输出签名 APK、构建元数据和校验文件；构建后使用 Android SDK 的签名校验工具检查证书指纹、签名方案和 package/applicationId，并把结果写入清单。

### 4.3 Android 私有安装流程

**测试开发者路径（ADB）**：

1. 开发者确认设备上已启用 USB 调试，`adb devices` 显示 `device` 而不是 `unauthorized`。
2. 安装 staging 或 debug 包：`adb install -r <apk>`；需要清空本地数据时显式使用卸载/清除数据，不把它当作普通升级。
3. 验证包名、版本、API 环境、登录、前后台恢复和卸载重装行为。

**授权用户路径（文件安装）**：

1. 用户通过受控文件传递获得与设备 CPU/系统匹配的 release APK；若采用安装站，则先登录受保护站点再下载。
2. 下载后对照页面上的 SHA-256；失败则删除文件并重新下载，不安装未知来源文件。
3. 系统弹出未知来源权限时，用户只给浏览器或文件管理器一次性权限；安装完成后关闭。
4. 打开 App，核对版本和环境标记，登录并完成一轮核心学习。
5. 新版本覆盖安装必须保留 App 本地数据；若数据库迁移失败，App 应停止使用并显示可恢复提示，不能静默删除学习数据。

不提供静默安装、后台替换 APK 或破解安装限制的功能。用户可以保留上一版 APK 以便回滚，但只有同一签名且版本号满足系统降级条件时才可覆盖；回滚前必须评估本地数据库向前迁移是否可逆。

## 5. iOS 构建、签名和私有安装

### 5.1 关键结论

不上 App Store 仍然需要 Apple 的签名链。iOS 不存在一个可对所有设备永久有效、无需 Apple 账号/配置文件的通用 IPA。可选路径如下：

| 路径 | 适用场景 | 有效性和限制 | 本项目定位 |
|---|---|---|---|
| Personal Team 免费开发签名 | 开发者自己验证少量设备 | 当前官方限制最多 10 个 App ID、3 台设备、每设备 3 个应用，App ID/设备登记及 profile 为 7 天期限，过期需重新构建安装；不适合日常用户长期使用 | 仅用于早期验证和没有付费开发者账号时的临时测试 |
| Apple Developer Program + Ad Hoc | 已登记 UDID 的项目成员、测试用户和私有设备 | 设备必须在开发者账号登记，profile 必须包含 UDID；证书/profile 有实际到期时间，设备数量和年度配额受 Apple 当前规则约束 | **主方案** |
| TestFlight | 方便测试人员安装、收集反馈 | 每个 build 最多测试 90 天；外部测试首次 build 需 Apple Beta Review，后续也可能审核；仍依赖 Apple 服务 | 可选，不是本 Spec 主分发方式 |
| 企业证书 | 企业内部满足资格的受管设备 | 资格、用途和审查严格，违规风险高 | **禁止使用** |

Apple 官方规则会随账号类型和时间调整。实现时以开发者账号后台、Xcode 当前提示和 Apple 官方文档为最终依据；不能在安装说明中把 Ad Hoc 写成“永久一年有效”，必须读取 profile 和证书的实际 `NotAfter`。

如果尚无可用 Apple 账号、Mac/云构建或目标 UDID，先完成共享功能和 Android 包，iOS 安装签名状态应标为“外部条件待准备”。可以提供 PWA 添加到主屏幕作为临时入口，但 PWA 不计为“原生 iOS 安装包已交付”，也不能声称已经满足本文的 BUILD-005。

### 5.2 Ad Hoc 登记和构建

付费开发者账号下，主流程如下：

1. 确认 Apple Developer Program 账号、团队 Team ID 和项目 bundle identifier `com.bft.learning` 已创建。
2. 收集每台 iPhone/iPad 的 UDID。优先让设备用户通过受控登记页面或 Xcode/Apple Configurator 获取并提交；不要把 UDID、姓名、邮箱和设备信息公开到公共文档。
3. 在开发者后台登记设备、创建 distribution certificate、创建包含已登记 UDID 的 Ad Hoc provisioning profile。设备新增、证书更换或 profile 更新后，必须重签并重新分发 IPA。
4. 在 Xcode 选择正确 Team、Bundle Identifier、签名证书和 profile，Archive 后使用 `Ad Hoc`/对应私有分发方式导出 IPA。构建日志不能包含证书私钥或密码。
5. 记录设备清单、profile UUID、profile 到期时间、证书指纹和 IPA SHA-256；将 IPA、必要的 manifest、安装说明和清单作为同一发布批次。

按 2026-12-02 查询的 Apple Devices overview，每个会员年度每产品家族最多登记 100 台；iPhone 和 iPad 分别属于不同家族。当年禁用设备不会返还名额，通常在新会员年度按后台流程重置。实际可用余量仍以当前账号后台为准，不能在产品承诺中写成无限设备。profile 过期或证书撤销后，原安装可能无法继续使用或升级；设备从清单禁用/移除不应被当作立即远程卸载或数据删除机制。

### 5.3 iOS 安装方式

**Xcode 直接安装**：适合开发者自己的 Mac 和连接的设备。设备信任开发者账号后可运行；免费 Personal Team 的短有效期必须在到期前重新运行/签名。

**Apple Configurator/USB**：适合项目现场为已经登记并符合 profile 的设备安装 IPA。需要 Mac、USB/受支持连接方式和用户明确操作；不是远程无限安装服务。

**Ad Hoc OTA 安装**：可在受保护的 HTTPS 安装站提供 IPA、`manifest.plist` 和安装链接。manifest 的 bundle identifier、版本、IPA URL、图标 URL 必须与签名包一致；IPA 和 manifest 都必须使用 HTTPS，设备 UDID 必须包含在 profile 中。安装站应要求登录或一次性授权，避免把 IPA 和设备名单暴露在公共目录。某些 iOS 版本/浏览器对 OTA 的行为会变化，因此必须用目标真机实测；不能把 OTA 当作绕过系统签名或过期限制的办法。

安装服务不能依赖“安装进程会继承浏览器会话 Cookie”这一假设。受保护门户先完成用户授权，再签发仅供该发布批次使用、安装时长足够的短期 HTTPS manifest/IPA 下载链接；系统安装进程应可直接访问这些资源，不能被重定向到交互登录页。链接是临时访问凭据，须可过期撤销，不在日志输出完整 token，不放用户密码、UDID或私钥。两阶段下载在目标设备上完成后才判 OTA 可用；不通过则改用 Configurator/USB，不降低签名校验。

OTA 的基本结构（字段值由发布脚本生成，以下为示意）如下：

```xml
<plist version="1.0">
  <dict>
    <key>items</key><array><dict>
      <key>assets</key><array>
        <dict><key>kind</key><string>software-package</string>
          <key>url</key><string>https://download.example/app/bft-1.0.0.ipa</string></dict>
      </array>
      <key>metadata</key><dict>
        <key>bundle-identifier</key><string>com.bft.learning</string>
        <key>bundle-version</key><string>1.0.0</string>
        <key>kind</key><string>software</string>
        <key>title</key><string>British Flow Through</string>
      </dict>
    </dict></array>
  </dict>
</plist>
```

示例不代表可直接上传的完整生产文件；发布脚本必须对 XML、HTTPS、文件 hash、profile bundle ID 和 IPA 元数据做一致性检查。iOS 的直接下载 `.ipa` 后点击安装通常不会绕过这些前提，失败时应回到 Xcode、Configurator 或合规 OTA 流程。

### 5.4 有效期、续签和设备变更

发布清单读取并记录以下日期：`profileNotAfter`、`certificateNotAfter`、（如适用）Apple 账号/构建凭据到期时间。维护者建立提前 30/14/7 天的续签提醒；若采用安装站或管理员界面，可在那里展示。到期后只发布新签名版本，不通过 App 内静默替换。续签流程是：检查证书/设备 → 重新生成 profile → 构建并签名 → 在至少一台 iPhone 和一台 iPad 安装验证 → 更新所选交付渠道 → 通知用户安装。

设备新增不应修改已经发布的 IPA，而应生成包含新 UDID 的新 profile 和新版本/重签产物。证书主动撤销、账号状态异常或设备从账号移除时，先停止分发旧包，保留用户数据和上一版安全备份，再按新的签名链重新安装。iOS App 本地数据库迁移必须兼容“旧包 → 新包”升级；重新安装或换 bundle identifier 可能清除沙盒数据，登录账号和云端进度必须能恢复。

## 6. 配置、环境隔离和安装站

### 6.1 构建配置

配置分为 `development`、`staging`、`production` 三层。每层至少有：

```text
VITE_APP_TARGET=web|native
VITE_API_ORIGIN=https://<对应环境的API域名>
VITE_WEB_ORIGIN=https://<对应环境的网站域名>
VITE_MOBILE_ENV=development|staging|production

# 原生构建配置/发布元数据，不放进通用Web变量
APP_ID=com.bft.learning[.staging]
WEB_BUILD_ID=<构建内容哈希>
MIN_SUPPORTED_APP_VERSION=<服务端允许的最低客户端版本>
```

`VITE_*` 会进入前端包，只允许公开配置；`VITE_API_ORIGIN` 是无 `/api` 路径的批准 HTTPS origin，APIAdapter 统一追加 `/api`，防止双重前缀。密码、refresh token、私钥、SMTP/AI 密钥、数据库连接串绝不能进入 VITE 变量、前端、安装包或公开安装站。签名凭据放 CI Secret 或原生工具用户目录。生产 App 启动时若发现 API 不是批准 HTTPS origin，应阻止登录并显示“客户端配置错误”，不能自动降级到 HTTP。平台、版本和同步协议请求头仅用于兼容性与可观测，不是授权证据。

### 6.2 安装站要求（仅选择下载站/OTA 时适用）

用户可以通过 USB/ADB、Configurator 或受控文件交付，不必先建设网站。只有选择 HTTPS 下载站或 iOS OTA 时，才按以下要求建设安装站：

- 全站 HTTPS，强制 HSTS；管理员发布需要身份验证和审计日志。
- 只展示已批准的 production/staging 版本；默认隐藏 debug 和未签名文件。
- 每个版本展示 appId、版本、构建时间、API 环境、适用平台、最小系统版本、文件大小、SHA-256、签名指纹、profile 到期时间（iOS）。
- 下载链接可撤销，必要时短时有效；不要把证书私钥、profile 私密信息或用户 UDID作为 URL 参数。
- 明确“检查 hash 不能替代系统签名验证”，并提供故障反馈和回滚版本入口。
- 禁止服务端返回远程 JavaScript 作为移动 App 的热更新内容。安装站只分发已审计的静态产物。

## 7. 构建元数据与产物清单

每个发布批次必须同时产出安装文件和 `release-manifest.json`（拟新增格式）。示例：

```json
{
  "product": "british-flow-through",
  "channel": "android-private|ios-adhoc|ios-personal-dev",
  "environment": "staging|production",
  "appId": "com.bft.learning",
  "versionName": "0.1.0",
  "versionCode": 10000,
  "gitCommit": "<full sha>",
  "gitDirty": false,
  "webBuildId": "<content hash>",
  "apiBaseUrl": "https://example.invalid/api",
  "minOs": { "android": "<verified>", "ios": "<verified>" },
  "artifact": { "file": "bft-android-0.1.0.apk", "sha256": "<sha256>" },
  "signing": { "fingerprint": "<public cert fingerprint>", "keyAlias": "<alias-or-redacted>" },
  "profileNotAfter": "<ios-only ISO timestamp>",
  "builtAt": "<ISO timestamp>",
  "toolchain": { "node": "<version>", "pnpm": "<version>", "capacitor": "<version>", "jdk": "<version>", "xcode": "<version>" },
  "dbSchema": "<client schema version>",
  "notes": "<release notes>"
}
```

`apiBaseUrl` 可公开但必须是批准环境；`keyAlias`、Team ID、设备 UDID 和 profile UUID 是否写入清单，按安装站访问权限决定。清单不得携带私钥、密码、access/refresh token。构建脚本应校验 Git 工作区干净、版本号递增、appId 与环境一致、产物 hash 与清单一致。

## 8. 版本升级、回滚与服务端兼容

移动发布不是只替换 APK/IPA。每次发布前要回答三件事：旧客户端能否继续调用当前 API、新客户端能否读取旧本地数据、服务器能否在发布失败时回到上一客户端版本。

采用以下顺序：

1. 先发布向后兼容的服务端字段/接口（新增字段可选，旧字段保留）；
2. 再发布包含新功能的 App；
3. 新客户端稳定后再启用需要它的服务端开关；
4. 删除旧接口前记录仍在线的最低客户端版本，并设置迁移窗口。

数据库迁移优先使用加列、加索引、增加可空字段等向前兼容方式，避免在一批用户尚未升级时删除/改名旧字段。客户端本地数据库也必须有 `schemaVersion` 和逐级 migration；迁移失败时保留原库备份和可诊断日志，禁止自动清空。

回滚保留最近至少两个同签名可安装版本及其清单。实际面向用户优先把上一稳定代码以更高构建号重新发布，避免依赖系统允许降级；Android ADB 的调试降级选项不能当作普通用户升级路径。服务器可以通过最低版本策略阻止已知严重缺陷客户端，但应给出升级地址；不要让服务端直接把用户踢出账号。若回滚涉及已经执行的本地 schema migration，应提供兼容读取；未同步学习事件必须先安全保存并成功归档，不能为回滚清库或卸载。不能假定旧包能读取新结构。

版本号规则：`versionName` 面向用户（例如 `0.1.0`），`versionCode`/`CFBundleVersion` 单调递增且每个渠道独立记录；`staging` 的版本号不得覆盖 production。相同 appId 的升级必须保持签名链和数据迁移兼容。

## 9. 构建和发布清单

### 9.1 开发合并前

- [ ] `pnpm typecheck` 与 `pnpm build` 通过，Web 产物无未提交调试日志和测试 API。
- [ ] Capacitor 依赖、原生工程和插件版本已写入 lockfile；`pnpm -C web exec cap doctor` 结果已归档。
- [ ] appId、显示名称、图标、启动图、API 环境和最小系统版本一致。
- [ ] Android/iOS 权限按实际功能最小化；无多余麦克风、定位或后台权限。
- [ ] 生产配置没有 HTTP、localhost、staging 域名、秘钥或测试账号。
- [ ] 原生 App 启动不依赖网站 Service Worker；BrowserRouter 深链接/返回键已验证。

### 9.2 Android 发布前

- [ ] release keystore 从受控密钥存储读取，未进入 Git 或构建日志。
- [ ] package/applicationId 为目标环境值；版本号递增；签名证书指纹与发布登记一致。
- [ ] APK 可在至少一台真实手机和一台真实平板全新安装、覆盖升级、卸载重装。
- [ ] A/B 均验证网络切换、后台恢复、键盘及已启用的发音能力；B 额外验证本地通知权限、离线数据库迁移和待同步事件。录音/麦克风仅在该版本启用时验证，不作为 A/B 默认门禁。
- [ ] 用 SDK 工具验证签名；生成 APK、清单、SHA-256、变更说明，通过已选择的 USB/受控文件/HTTPS 下载渠道交付。
- [ ] 最终交付文件 hash 一致，安装指导明确未知来源权限和回滚版本；采用安装站时再验证下载站路径。

### 9.3 iOS 发布前

- [ ] 使用正确 Team、bundle identifier、证书和 profile；目标 UDID 已登记。
- [ ] IPA 不是模拟器产物；若采用下载站/OTA，IPA、manifest 和安装站资源均使用 HTTPS。
- [ ] 在至少一台 iPhone、一台 iPad 完成首次安装、覆盖升级、后台恢复和网络异常测试；权限拒绝按该版本启用能力验证，B 才验证离线数据库/提醒，录音仅启用时适用。
- [ ] 记录 profile/证书 `NotAfter`，设置维护者 30/14/7 天提醒；profile 更新后重新签名。
- [ ] 若采用 OTA，manifest 的 bundle ID、版本、URL、图标和 hash 一致；所选方式至少保留一条已验证的 Xcode/Configurator/OTA 安装恢复路径。
- [ ] Personal Team 包明确写“短期开发测试”，不发给长期用户；Ad Hoc 包明确设备登记要求。

### 9.4 发布批次

- [ ] Git commit、构建机、工具链和构建时间已写入清单。
- [ ] 服务端 API 向前兼容，数据库迁移已先在 staging 备份恢复演练。
- [ ] 复核 appId、版本、环境、签名指纹和 hash；多人项目可由第二位成员复核，单人项目执行独立步骤的受控自检并留记录。
- [ ] 保留上一版安装包、清单、构建日志摘要和回滚说明。
- [ ] 通知用户变更内容、安装方式、最低系统、有效期（iOS）和数据备份建议。

## 10. 安装验收 ID（构建侧）

主 Spec 负责业务功能验收；以下只作为构建和分发门禁。A 为可独立交付的联网版，B 为含离线/续学/提醒的日常使用版。A 不因尚未实现 B 的离线数据库而被判“不可安装”，但其产物和安装说明必须明确当前联网边界；B 才执行完整离线数据与迁移验收。

| ID | 验收内容 | 通过条件 |
|---|---|---|
| BUILD-001 | Android release 签名 | `com.bft.learning` APK 可安装，系统签名校验通过，证书指纹匹配清单 |
| BUILD-002 | Android 覆盖升级 | A 保留账号与已有本地状态；B 额外验证离线数据库/待同步事件与云端进度按主 Spec 保留 |
| BUILD-003 | Android staging 隔离 | staging 包不能请求 production API，包名与图标/环境标记可识别 |
| BUILD-004 | Android 私有分发 | 所选 USB/受控文件/HTTPS 渠道交付成功，hash 校验、安装说明和回滚版本可用 |
| BUILD-005 | iOS Ad Hoc 首装 | 已登记的 iPhone/iPad 可通过 Xcode、Configurator 或受控 OTA 安装并启动 |
| BUILD-006 | iOS 非登记设备 | 不在 profile 的设备不能被误认为可安装；交付说明写明登记要求和错误处理 |
| BUILD-007 | iOS 覆盖升级 | A 保留账号与已有状态；B 同 bundle ID、同签名链的 IPA 覆盖安装不清除离线数据库和待同步事件 |
| BUILD-008 | iOS profile 到期提示 | 清单记录实际到期日，维护者建立 30/14/7 天提醒；安装站仅采用时展示 |
| BUILD-009 | iOS 续签 | 新 profile/证书重签后至少一台 iPhone、一台 iPad 可升级，旧云端数据可恢复 |
| BUILD-010 | 无商店边界 | 未引入商店审核、IAP/Play Billing 或企业签名依赖；私有安装文档和权限说明完整 |
| BUILD-011 | 版本回滚 | 保留上一版同签名产物；服务端仍兼容上一版，失败发布可按操作手册恢复 |
| BUILD-012 | 构建可追溯 | 每个产物有 commit、环境、工具链、hash、签名指纹和发布人审计记录 |

## 11. 常见故障与处理

| 现象 | 优先检查 | 处理方式 |
|---|---|---|
| Android 安装“解析包错误” | 下载是否完整、系统架构、最低系统、hash | 重新下载匹配产物；不要把任意 APK 重命名为可安装包 |
| Android 覆盖安装失败 | appId 或签名证书是否变化 | 使用同一 release keystore；若确实换证书，只能走迁移/重新安装方案 |
| Android 打开仍访问 localhost | API 构建环境变量或 Vite fallback | 检查 release manifest 和请求日志，禁止生产降级 HTTP/localhost |
| iOS “无法安装” | UDID 是否在 profile、profile 是否过期、IPA 是否为设备包 | 重新登记设备、生成 profile、重签；不要反复发送同一过期 IPA |
| iOS “开发者不受信任/无法验证” | 账号信任、网络、证书状态 | 按 Xcode/系统提示信任并联网验证；检查证书是否撤销 |
| OTA 点开无反应 | manifest/IPA URL 是否 HTTPS、MIME、bundle ID、设备是否登记 | 用目标系统真机抓取 URL 并校验 XML；保留 USB 安装路径 |
| 更新后数据消失 | appId/签名变化、卸载重装、迁移失败 | 恢复同包名同签名；先从云端重新登录，禁止未经确认清库 |
| iOS 突然过期 | profile/certificate NotAfter 或免费签名期限 | 提前续签重装；免费签名只用于短期开发，不承诺长期维护 |
| 设备被误发 staging 包 | 安装站权限和环境标记不足 | 撤销链接、增加登录与明显环境标记，重新发布 production 包 |
| 用户拿到的包被篡改 | hash 不一致或签名失败 | 不安装，删除并重新从受保护站下载；检查发布站和审计日志 |

## 12. 官方依据与查验日期

以下链接为 2026-12-02 编写时使用的官方来源。Apple、Capacitor、Android 和 Xcode 的版本规则会变化；每次发布前应重新打开对应页面并把实际版本写入构建清单。

- [Capacitor Getting Started](https://capacitorjs.com/docs/getting-started)：在现有 Web 项目中初始化 Capacitor、设置 webDir、添加平台。
- [Capacitor Environment Setup](https://capacitorjs.com/docs/getting-started/environment-setup)：Android/iOS 的工具链和开发环境要求。
- [Apple Developer Program](https://developer.apple.com/programs/)：开发者计划、签名和分发资格的入口。
- [Apple Developer account overview](https://developer.apple.com/help/account/basics/about-your-developer-account/)：Personal Team 的 10 App ID、3 设备、每设备 3 应用和 7 天期限。
- [Apple Devices overview](https://developer.apple.com/help/account/devices/devices-overview)：Ad Hoc 设备登记、每会员年度每产品家族 100 台及禁用不释放名额。
- [Apple TN3125：Inside Code Signing: Provisioning Profiles](https://developer.apple.com/documentation/technotes/tn3125-inside-code-signing-provisioning-profiles)：provisioning profile 与代码签名关系。
- [Apple Distributing your app for beta testing and releases](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases)：Xcode 导出、Ad Hoc/TestFlight 等分发路径。
- [Apple TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview)：每 build 90 天以及外部测试审核前提。
- [Android Developers：Sign your app](https://developer.android.com/studio/publish/app-signing)：Android 签名、密钥和升级兼容性。
- [Android Developers：Build your app for release](https://developer.android.com/build/building-cmdline)：命令行构建和 release 产物说明。

官方文档只说明平台规则，不替代本项目的设备实测。特别是 iOS 免费签名的数量/有效期、Ad Hoc 设备配额、安装站行为和具体 Xcode 版本，应以当前账号后台、目标设备和构建日志为准；本文没有把这些可变条件写成无条件承诺。

## 13. 最小交付物定义

当且仅当以下物品齐全，才可把一个版本称为“可交付的私有 App 构建”：

1. Android：目标环境的 release APK、SHA-256、签名证书指纹、`release-manifest.json`、安装/回滚说明。
2. iOS：与分发路径匹配的 IPA、profile/证书到期记录、必要的 OTA manifest 或 Xcode/Configurator 安装说明、`release-manifest.json`。
3. 两个平台：源码 commit、Web build ID、API 环境、工具链、设备测试记录和已知问题清单。
4. 交付渠道：USB/受控文件或经验证的私有安装方式及操作说明。**仅选择下载站/OTA 时**，还需 HTTPS、访问控制、版本列表、hash 展示、上一版回滚入口；所有方式均不得泄露证书私钥和密码。
5. 运维：Android keystore 加密备份；Apple 证书/profile 续签负责人；到期提醒；撤销和重新签名预案；服务端向前兼容窗口。

不满足上述条件时，可以称为开发调试包或临时测试包，但不能称为“可供用户长期使用的正式 App”。
