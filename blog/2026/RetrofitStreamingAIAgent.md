# Retrofit Streaming 实现 AI Agent：Compose + SSE + 工具调用全解析

> 发布日期：2026-08-20

## 简介

最近基于 Compose 实现了一个支持 DeepSeek / Kimi / GLM 的多厂商 AI Agent 应用：Retrofit 走 SSE 流式输出，Agent 循环支持工具调用（如天气查询），消息支持文本、Markdown、图片、天气卡片等多种渲染形态，持久化用 Room 封装，列表在"位于底部"时自动跟随新内容滚动。本文拆解其中最核心的几个技术点。

整体架构分为四层：

```
UI 层        ChatScreen / MessageBubble / WeatherCard / MarkdownRenderer
编排层       AgentRunner（多轮工具调用循环）
网络层       OpenAiCompatibleProvider（Retrofit + SSE 流式解析）
数据层       Room + ContentBlockCodec（多类型消息块持久化）
```

## 一、Retrofit 如何做 SSE 流式

Retrofit 默认会把整个响应体读进内存才返回（OkHttp 转换器内部完成），对"打字机效果"是致命的。解法是给接口加 `@Streaming`，直接返回未消费的 `ResponseBody`，由我们自己逐行读取：

```kotlin
private interface OpenAiRetrofitApi {

    @Streaming
    @POST
    suspend fun chatCompletions(
        @Url url: String,
        @Header("Authorization") authorization: String,
        @Body body: ChatCompletionRequest
    ): Response<ResponseBody>
}
```

几个关键细节：

1. **`@Url` 传完整地址**。base_url 可能是 `https://api.deepseek.com`，也可能是带 `/v1` 的自定义网关，把拼接逻辑放到调用方，一个接口同时兼容 DeepSeek、Kimi、GLM 等所有 OpenAI 兼容厂商。
2. **`@Streaming` 必须加**。没有它，OkHttp 的转换器会在后台线程把整个 body 读完，流式无从谈起。
3. **`Response<ResponseBody>` 而非直接 `ResponseBody`**。这样我们还能读取 HTTP 状态码，把服务端的 4xx/5xx 错误体解析成可读的报错信息，而不是抛一个裸的 `HttpException`。

拿到 `ResponseBody` 后，逐行解析 SSE 协议。要写对解析器，得先真正理解协议本身。

### 1.1 SSE 协议基础：报文格式与分帧规则

SSE（Server-Sent Events，`text/event-stream`）是 HTTP 之上的单向流协议：响应头带着 `Content-Type: text/event-stream`，之后服务器可以**永远不结束这个响应**，持续往里写文本。协议的核心是两条规则：

- **分帧规则**：一个完整的 event 由若干行组成，**以空行（`\n\n`）作为 event 的结束边界**；
- **行语义**：每一行是 `字段名: 值` 的形式，SSE 只定义了 4 个字段。

一条原始的 SSE 响应长这样（`▏` 表示换行符，方便看清分帧）：

```
HTTP/1.1 200 OK
Content-Type: text/event-stream

: ping                                    ← 以冒号开头 = 注释行，常被网关当心跳，客户端必须忽略
▏
data: {"id":"cmpl-1","choices":[{"delta":{"content":"你"}}]}
▏
data: {"id":"cmpl-1","choices":[{"delta":{"content":"好"}}]}
▏
data: [DONE]
▏
```

四个字段的语义：

| 字段 | 语义 | OpenAI 兼容流里的实际情况 |
|---|---|---|
| `data:` | event 的数据载荷 | 唯一被使用的字段，一行一个 JSON chunk |
| `event:` | 事件类型名 | OpenAI 协议不使用，解析时跳过 |
| `id:` | 事件 ID，配合 `Last-Event-ID` 断线重连 | 不使用，跳过 |
| `retry:` | 建议的重连间隔毫秒数 | 不使用，跳过 |
| `:` 开头 | 注释行 | 常见！网关用它发 `: ping` 心跳保活 |

两个容易踩错的细节：

1. **`data:` 后面的空格是可选的**。标准规定 `data:` 后如果有且仅有一个空格，会被剥掉。所以解析时要写 `removePrefix("data:")` 后再剥一次前导空格，不能 `removePrefix("data: ")` 一刀切——有些网关就不带空格。
2. **一个 event 可以有多行 `data:`**，按标准要用 `\n` 拼接后再整体处理。实践中 OpenAI 协议都是单行 JSON，但自行网关偶发多行，稳妥做法还是累积到缓冲再派发。

### 1.2 Chat Completions 流式 chunk 的结构

每个 `data:` 里的 JSON 是同一 schema 的 chunk，关键在 `choices[].delta`——它与非流式响应的 `message` 不同，**只携带增量**：

```json
{
  "id": "cmpl-xxx",
  "object": "chat.completion.chunk",
  "created": 1755600000,
  "model": "deepseek-chat",
  "choices": [{
    "index": 0,
    "delta": {
      "role": "assistant",                        // 只有第一个 chunk 带
      "content": "今",                             // 正文增量，逐 token 下发
      "reasoning_content": "用户想问天气...",        // 思考过程增量（DeepSeek R 系列）
      "tool_calls": [{ "index": 0, ... }]          // 工具调用分片，见第三节
    },
    "finish_reason": null                          // 最后一个 chunk 才有值："stop" / "tool_calls"
  }],
  "usage": null                                    // 部分厂商最后一个 chunk 回填完整 usage
}
```

解析 chunk 时的增量语义：

- **`content`**：直接追加到当前轮草稿，这就是"打字机效果"的来源；
- **`reasoning_content`**：同属增量，单独渲染到思考区域，与正文分开聚合；
- **`delta` 中不存在的字段就是 null**，`kotlinx.serialization` 需要可空声明 + `ignoreUnknownKeys = true`，不同厂商会塞各种私有字段；
- **`finish_reason`**：`"stop"` 表示纯文本回答结束；`"tool_calls"` 表示模型想调工具，接下来该走 Agent 循环；
- **流结束信号**：一条特殊的 `data: [DONE]`（裸文本，不是 JSON），收到即代表本次流正常终结。

### 1.3 解析器实现：状态机 + 缓冲

逐行读、按空行分帧、缓冲 data 行——本质是一个三态行解析状态机：

```kotlin
val reader = responseBody.byteStream().bufferedReader(Charsets.UTF_8)
val dataBuffer = StringBuilder()

var finishedByDone = false
while (true) {
    currentCoroutineContext().ensureActive()
    val line = reader.readLine() ?: break
    when {
        line.isEmpty() -> {
            // 空行 = 一个完整 SSE event 结束，派发缓冲中的 data
            if (!dispatchSseEvent()) { finishedByDone = true; break }
        }
        line.startsWith(":") -> Unit                 // SSE 注释/心跳，跳过
        line.startsWith("data:") -> {                // 累积 data 行（可能多行拼一个 JSON）
            val piece = line.removePrefix("data:").let {
                if (it.startsWith(" ")) it.substring(1) else it
            }
            if (dataBuffer.isNotEmpty()) dataBuffer.append('\n')
            dataBuffer.append(piece)
        }
        else -> Unit                                 // 忽略 event: / id: / retry: 等字段
    }
}
```

`dispatchSseEvent` 内部把缓冲的 payload 判空、识别 `[DONE]`、按 JSON 解析后拆出三类增量：

```kotlin
suspend fun dispatchSseEvent(): Boolean {
    if (dataBuffer.isEmpty()) return true
    val payload = dataBuffer.toString()
    dataBuffer.clear()
    if (payload.trim() == "[DONE]") return false     // 收到 DONE，正常结束流

    val chunk = runCatching {
        json.decodeFromString(StreamChunk.serializer(), payload)
    }.getOrNull()                                    // 坏行直接丢弃，不让流中断

    chunk?.choices?.forEach { choice ->
        choice.delta.reasoning_content?.takeIf { it.isNotEmpty() }
            ?.let { emit(ProviderStreamEvent.ReasoningDelta(it)) }
        choice.delta.content?.takeIf { it.isNotEmpty() }
            ?.let { emit(ProviderStreamEvent.TextDelta(it)) }
        choice.delta.tool_calls?.takeIf { it.isNotEmpty() }
            ?.let { toolAccumulator.append(it) }
    }
    return true
}
```

### 1.4 容错设计：为"不完美网关"而写

真实世界里 OpenAI 兼容网关质量参差，解析器必须按"最坏情况"设计，本项目总结了四条容错规则：

1. **心跳与注释行忽略**：`: ping`、空注释行、网关插入的非标准 JSON（如 `{"type":"heartbeat"}`）都不能打断流；
2. **坏行降级不抛异常**：`decodeFromString` 用 `runCatching` 包住，单个坏 chunk 只丢这一行，绝不让整条流崩掉；
3. **无 `[DONE]` 兜底**：部分网关发完内容直接断开 TCP 连接，此时 `readLine()` 返回 null 退出循环，循环后要兜底派发一次残余 buffer 和累积的工具调用（下一节的 `emitToolCallsOnce`），否则最后一小段文本和工具参数会静默丢失；
4. **错误响应先于协议处理**：HTTP 状态码非 2xx 时，body 不是 SSE 而是 JSON 错误体（如 `{"error":{"message":"Incorrect API key"}}`），要先按 HTTP 错误解析成可读信息抛出，绝不能把它当 SSE 流解析。

一句话总结 SSE 客户端解析的本质：**按空行分帧，缓冲 `data:` 行，容忍一切噪音，`[DONE]` 与连接断开都要能正确收尾**。


## 二、取消即断流：协程与阻塞 IO 的桥接

`readLine()` 是阻塞调用，不会感知协程取消。用户点"停止生成"时，必须立刻关闭底层流让 `readLine` 返回，否则连接会一直挂到服务端断开：

```kotlin
val cancellationHandle = currentCoroutineContext().job.invokeOnCompletion { cause ->
    if (cause is CancellationException) runCatching { responseBody.close() }
}
```

配合循环开头的 `ensureActive()`，形成双保险：取消时 `invokeOnCompletion` 立刻关闭流 → `readLine()` 因流关闭抛 IO 异常退出 → `finally` 里统一清理并再次 `close()`。

## 三、工具调用分片合并：ToolCallAccumulator

流式模式下，一次工具调用不是一整块 JSON，而是按 `index` 切成许多 delta 分片陆续下发：

```
delta.tool_calls[0]: {index:0, id:"call_1", function:{name:"get_weather"}}
delta.tool_calls[1]: {index:0, function:{arguments:"{\"city\""}}
delta.tool_calls[2]: {index:0, function:{arguments:" 转\"北京\"}"}}
```

必须按 index 把 id、name 和 arguments 字符串逐片拼接，等流结束才能拿到完整参数。`ToolCallAccumulator` 就是做这件事：

```kotlin
internal class ToolCallAccumulator {
    private val items = sortedMapOf<Int, MutableToolCall>()

    fun append(deltas: List<StreamToolCallDelta>) {
        deltas.forEach { d ->
            val slot = items.getOrPut(d.index) { MutableToolCall() }
            d.id?.let  { slot.id = it }
            d.function?.name?.let      { slot.name = it }
            d.function?.arguments?.let { slot.arguments.append(it) }
        }
    }
    fun toToolCalls(): List<ToolCall> = ...
}
```

注意一个坑：部分网关不发 `[DONE]` 就直接断开连接，所以流自然结束后要兜底把残余 buffer 和累积的工具调用吐出去，否则会出现"模型明明要调工具，参数却永远拼不完整"的灵异现象。

## 四、AgentRunner：多轮工具调用编排

Agent 的本质是一个循环：模型回复 → 有工具调用就执行工具 → 把结果回填对话历史 → 再次请求，直到模型给出纯文本回答。编排器通过回调接口把中间状态实时推给 UI：

```kotlin
interface AgentStreamCallback {
    suspend fun onReasoningUpdate(fullReasoning: String)        // 思考过程
    suspend fun onDraftTextUpdate(currentRoundText: String)     // 本轮草稿（未定稿）
    suspend fun onCommittedBlocksUpdate(committedBlocks: List<ContentBlock>) // 已定稿内容块
    suspend fun onStatusChange(status: String?)                 // "正在调用工具: get_weather"
}
```

两个设计点：

1. **草稿与定稿分离**。每轮流式文本先作为"草稿"实时渲染，本轮结束才提交为正式 `ContentBlock` 落库，避免流式中间态污染持久化数据。
2. **轮次硬上限**。对不配合的服务端（永远返回工具调用而不给最终答案），必须设置最大轮次强制收敛，防止无限循环烧 token。

工具执行完把结果以 `role: "tool"` 消息回填，带上 `tool_call_id`，这就是 OpenAI 协议里 Function Calling 的标准回合。

## 五、多类型消息：ContentBlock + ContentBlockCodec

Agent 的回复不该只是一段字符串。消息模型设计为"一条消息 = 多个内容块"：

```kotlin
sealed class ContentBlock {
    data class Text(val text: String) : ContentBlock()
    data class Markdown(val markdown: String) : ContentBlock()
    data class Image(val url: String) : ContentBlock()
    data class Weather(val data: WeatherData) : ContentBlock()
    data class Unknown(val type: String, val raw: String) : ContentBlock()
}
```

`Unknown` 是关键的兼容设计：未来厂商新增内容类型（如视频、音频）时，旧版本 App 不会崩溃，只是降级显示原始数据。

Room 持久化用 TypeConverter（`ContentBlockCodec`）把整个 block 列表编码成 JSON。这里有个必须按元素隔离的细节：codec 解析要逐元素 try-catch，某个块损坏时只丢这一个块，而不是让整条消息反序列化失败。

数据库层做了 `ProviderConfig` 抽象，`providerId` + `model` 是消息的必填字段，天然兼容多厂商：切到 Kimi 或 GLM 时只是换了一个 Provider 实例，存储和 UI 层完全复用。

## 六、Compose 吸底列表：反向 LazyColumn

聊天界面最经典的交互难题：流式内容不断增长，怎么让列表"在底部时一直贴底、用户上滑阅读时别打扰"？

方案是**反向布局**——用 `reverseLayout = true` 的 LazyColumn，最新消息固定在索引 0，"贴近底部"就等价于"滚动位置为 0"：

```kotlin
LazyColumn(
    reverseLayout = true,
    state = listState,
    modifier = Modifier.fillMaxSize()
) {
    items(messages, key = { it.id }) { MessageBubble(it) }
}
```

跟随策略：

- 监听 `listState.firstVisibleItemIndex == 0 && firstVisibleItemScrollOffset == 0` 判定"位于底部"；
- 位于底部时，新消息到达或流式内容增长 → `listState.animateScrollToItem(0)` 持续贴底；
- 用户上翻后布尔条件变 false，停止自动跟随，同时显示"回到底部"悬浮按钮；
- 用户自己发送新消息时强制吸底。

反向布局还顺手解决了 `LazyColumn` 正序布局下新 item 插入时 scroll 位置漂移的经典问题。

## 七、一个隐蔽的坑：encodeDefaults

用 kotlinx.serialization 定义 `ChatCompletionRequest`（含 `stream: true` 默认值、`tool_calls` 的 `type: "function"` 默认值）时，如果 Json 配置保持默认的 `encodeDefaults = false`，这些默认值字段**根本不会被写入请求 JSON**——服务端收到 `stream` 缺失的请求，直接返回一整段 JSON 而不是 SSE 流，流式静默失效且不易察觉：

```kotlin
private val json = Json {
    encodeDefaults = true   // 必须显式打开，否则 stream=true / type="function" 不会被序列化
    ignoreUnknownKeys = true
}
```

这是第一轮单测抓出来的真实 bug：22 个 JVM 单测里失败 6 个，其中就包含"请求体里没有 stream 字段"。**接口协议类的默认值语义必须与序列化行为对齐**，这类问题在静态检查里完全看不出来，只能靠单测钉住。

## 八、多厂商兼容：Provider 抽象

所有主流国产大模型（DeepSeek、Kimi、GLM）都提供 OpenAI 兼容接口，所以只需要一个抽象：

```kotlin
interface AiProvider {
    suspend fun listModels(config: ProviderConfig): List<String>
    suspend fun streamChat(
        config: ProviderConfig,
        messages: List<AgentMessage>,
        tools: List<ToolDefinition>,
        emit: suspend (ProviderStreamEvent) -> Unit
    )
}
```

`OpenAiCompatibleProvider` 是唯一实现，不同厂商只是 `baseUrl` 与模型列表不同。接入新厂商的成本接近零——填一个 URL 就完成了。

## 总结

| 技术点 | 关键手段 |
|---|---|
| SSE 流式 | Retrofit `@Streaming` + `Response<ResponseBody>` 逐行解析 |
| 取消断流 | `invokeOnCompletion` 关流 + `ensureActive()` |
| 工具调用 | 按 index 累积 delta 分片，流结束兜底合并 |
| Agent 编排 | 草稿/定稿分离 + 轮次硬上限的多轮循环 |
| 多类型消息 | sealed ContentBlock + Unknown 兼容 + Room Codec |
| 吸底列表 | `reverseLayout` + 位于底部判定 + 主动跟随 |
| 协议陷阱 | `encodeDefaults = true`，否则 stream 字段静默丢失 |

完整代码已开源：[github.com/Jayqiu/AIAgent](https://github.com/Jayqiu/AIAgent)。整体感受是：AI 客户端的核心难点不在"调 API"，而在**流式与协程的桥接、工具调用的分片协议、以及多厂商兼容的抽象设计**——把这三件事做扎实，UI 层反而是最轻松的部分。
