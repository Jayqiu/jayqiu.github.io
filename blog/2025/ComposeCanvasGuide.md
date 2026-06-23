# Android Compose Canvas 详细解析：从基础到进阶的完整指南

## 简介

Jetpack Compose 的 Canvas 是替代传统 View `onDraw` 的现代化绘制方案。它用声明式 DSL 取代命令式的 `Canvas/Paint`，让自定义绘制与状态、动画、手势无缝融合。本文从入口、API、变换、性能到实战，系统梳理 Compose Canvas 的完整知识体系。

## 一、三种"画布"入口

| 入口 | 用途 | 触发时机 |
|------|------|---------|
| `Canvas(modifier)` | 创建独立画布节点 | 作为布局的一部分 |
| `Modifier.drawBehind { }` | 在组件**背后**绘制 | 内容绘制前 |
| `Modifier.drawWithContent { }` | 在组件**之上**叠加 | 内容绘制后 |
| `Modifier.drawWithCache { }` | 缓存 Paint/Path | 可选缓存 |

**最佳实践**：自定义背景用 `drawBehind`；需要命中测试区域用 `drawWithContent`；复杂图形用 `drawWithCache` 避免重组时重建 Path。

```kotlin
Canvas(
    modifier = Modifier
        .size(200.dp)
        .drawWithCache {
            val path = Path().apply { /* 复杂构建 */ }
            onDrawBehind { drawPath(path, Color.Red) }
        }
) { /* 可继续绘制 */ }
```

## 二、DrawScope 绘图作用域

进入绘制 lambda 后获得的核心对象：

- `size: Size` — 当前画布尺寸
- `layoutDirection: LayoutDirection`
- `density: Float`
- `drawContext.canvas: NativeCanvas`（兼容旧 API 的逃生口）

## 三、基础绘制 API 全清单

```kotlin
// 基础形状
drawLine(color, start, end, strokeWidth, cap, pathEffect, alpha, blendMode)
drawRect(color, topLeft, size, style, alpha, ...)
drawRoundRect(...)
drawCircle(color, radius, center, ...)
drawEllipse(color, topLeft, size, ...)
drawArc(color, startAngle, sweepAngle, useCenter, topLeft, size, style)

// 路径
drawPath(path, brush, style, alpha, ...)
drawPoints(pointMode, points, brush, strokeWidth, cap)

// 图片
drawImage(image, srcOffset, srcSize, dstOffset, dstSize, alpha, style, blendMode, colorFilter)

// 文本
drawText(textMeasurer, text, topLeft, style, overflow, softWrap, maxLines, size)
```

## 四、Brush 体系取代传统 Paint

Compose 用 `Brush` 抽象所有"着色逻辑"，比 Paint 更安全、组合性更强。

```kotlin
// 实色
val solid = SolidColor(Color.Red)

// 线性渐变
Brush.verticalGradient(0f to Red, 1f to Blue)
Brush.horizontalGradient(listOf(Color.Transparent, Color.Black), startX, endX)

// 径向渐变
Brush.radialGradient(colors, center, radius, tileMode)

// 扫描渐变（圆环常用）
Brush.sweepGradient(colors, center)

// 图片笔刷
ShaderBrush(shader) → ImageShader / RuntimeShader（API 33+）
```

### Style 控制

```kotlin
Stroke(width = 4.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round, pathEffect = ...)
Fill
```

### BlendMode 混合模式

29 种混合模式可选（如 `SrcOver` 默认、`Plus`、`Multiply`、`Screen`、`Xor`、`Clear`），用于实现发光、阴影、挖洞等视觉效果。

## 五、Path 路径绘制深入

### 5.1 基础构造

```kotlin
val path = Path().apply {
    moveTo(100f, 100f)
    lineTo(200f, 200f)
    quadraticBezierTo(250f, 100f, 300f, 200f)   // 二次贝塞尔
    cubicTo(350f, 250f, 400f, 100f, 450f, 200f) // 三次贝塞尔
    arcTo(Rect(0f, 0f, 100f, 100f), 0f, 270f, false)
    close()
}
```

### 5.2 PathEffect 路径效果

```kotlin
PathEffect.dashPathEffect(floatArrayOf(20f, 10f), phase)   // 虚线
PathEffect.cornerPathEffect(20f)                            // 圆角
PathEffect.stampPathEffect(...)                             // 印章
PathEffect.chainPathEffect(e1, e2)                         // 链式
```

### 5.3 路径布尔运算

```kotlin
val combined = path1.combine(path2, PathOperation.Difference)
val intersect = path1.op(path2, PathOperation.Intersect)
```

支持 `Difference` / `Intersect` / `Xor` / `Union` 多种组合方式。

## 六、坐标变换与裁剪

### 6.1 变换

```kotlin
translate(left, top) { /* 绘制 */ }
rotate(degrees, pivot) { /* 绘制 */ }
scale(x, y, pivot) { /* 绘制 */ }

// 矩阵级控制
withTransform({
    transformMatrix(Matrix().apply { rotateZ(45f) })
}) { drawRect(...) }
```

### 6.2 裁剪

```kotlin
clipRect(left, top, right, bottom) { ... }
clipPath(path, clipOp = ClipOp.Intersect) { ... }
clipRoundedRect(...)
```

> ⚠️ 裁剪会破坏图层合并，频繁使用会导致 GPU 性能下降。

## 七、文本绘制

`rememberTextMeasurer` 是 Compose 1.5+ 推荐的文本绘制方式，可获取每段文字位置、命中区域，配合手势做富文本交互。

```kotlin
val measurer = rememberTextMeasurer()
Canvas(Modifier.fillMaxSize()) {
    val layout = measurer.measure(
        AnnotatedString("Hello Compose"),
        style = TextStyle(fontSize = 24.sp, fontWeight = FontWeight.Bold)
    )
    drawText(layout, color = Color.Red, topLeft = Offset(100f, 100f))
}
```

支持 `maxLines`、`overflow = TextOverflow.Ellipsis`、`softWrap`，行为与 `Text` 组件一致。

## 八、性能优化核心

### 8.1 重组陷阱

```kotlin
// ❌ 错误：每次重组都重建 Path
Canvas(Modifier.size(200.dp)) {
    val path = Path().apply { /* 复杂构建 */ }  // 反复分配
    drawPath(path, Color.Red)
}

// ✅ 正确：使用 drawWithCache 缓存
Canvas(Modifier.size(200.dp).drawWithCache {
    val path = Path().apply { /* 复杂构建 */ }
    onDrawBehind { drawPath(path, Color.Red) }
})
```

### 8.2 GraphicsLayer（GPU 离屏层）

适用于模糊、阴影、3D 变换等需要离屏缓冲的场景：

```kotlin
val graphicsLayer = rememberGraphicsLayer()
Canvas(Modifier.fillMaxSize().graphicsLayer {
    compositingStrategy = CompositingStrategy.Offscreen
    rotationZ = angle
}) { /* ... */ }
```

### 8.3 关键指标

- 避免在 draw lambda 中**分配对象**（Path、Paint、List）
- 使用 `remember { ... }` 持有测量结果
- 大型场景（地图、图表）用 `Modifier.drawWithCache`

## 九、手势与 Canvas 交互：签名板实战

```kotlin
val strokes = remember { mutableStateListOf<MutableList<Offset>>() }
var currentStroke by remember { mutableStateOf<MutableList<Offset>?>(null) }

Canvas(
    Modifier
        .fillMaxSize()
        .pointerInput(Unit) {
            detectDragGestures(
                onDragStart = { offset ->
                    currentStroke = mutableListOf(offset).also { strokes.add(it) }
                },
                onDrag = { change, _ -> currentStroke?.add(change.position) }
            )
        }
        .drawWithCache {
            val path = Path()
            onDrawBehind {
                strokes.forEach { stroke ->
                    if (stroke.size > 1) {
                        path.reset()
                        path.moveTo(stroke.first().x, stroke.first().y)
                        stroke.drop(1).forEach { path.lineTo(it.x, it.y) }
                        drawPath(path, Color.Black,
                            style = Stroke(4f, cap = StrokeCap.Round))
                    }
                }
            }
        }
)
```

## 十、实战案例速查

| 案例 | 关键 API |
|------|---------|
| **圆形进度条** | `drawArc(useCenter=false, style=Stroke)` + `sweepAngle` 动画 |
| **饼图** | `drawArc(useCenter=true)` + 累计 sweepAngle + 文字标注 |
| **折线图** | `drawLine` + 圆点 `drawCircle` + PathEffect 虚线网格 |
| **仪表盘** | `rotate` 刻度线 + `drawText` 数字 + 指针 `drawPath` |
| **评分星** | `drawPath` 五角星 + 部分填充 |
| **水波纹** | `Brush.verticalGradient` + `Path` sin 曲线 + 动画 |

## 十一、与传统 View Canvas 对比

| 维度 | View Canvas | Compose Canvas |
|------|------------|----------------|
| API 风格 | 命令式（Paint/Canvas） | DSL 风格，函数即绘制 |
| 状态管理 | invalidate() | 自动重组 |
| 集成 | 需继承 View | Modifier 任意叠加 |
| 文本 | Paint.measureText | TextMeasurer / AnnotatedString |
| 着色 | Paint.shader | Brush 体系 |
| 学习曲线 | 老 Android 程序员友好 | 函数式编程友好 |

## 十二、新版本关键改进（1.6+ → 2.0）

1. **`rememberTextMeasurer`** 取代旧版 `nativeCanvas.drawText`
2. **`GraphicsContext.createGraphicsLayer()`**：更轻量的离屏层
3. **`Modifier.blur(radius)`** 内置模糊（替代 RenderEffect 包装）
4. **Lazy Canvas**（实验中）：超大画布分块渲染
5. **`Brush.linearGradient` 支持 TileMode.Custom**：自定义色标重复模式

## 十三、推荐学习路线

```
入门 → 基础形状 (Line/Rect/Circle) + Modifier.drawBehind
   ↓
进阶 → Path 构造 + Brush 渐变 + Style 描边
   ↓
核心 → Transform 变换 + 裁剪 + BlendMode
   ↓
高级 → TextMeasurer + drawWithCache + GraphicsLayer 性能优化
   ↓
实战 → 手势交互 + 动画驱动 + 自定义复杂组件
```

---

**作者**: JayQiu  
**创建时间**: 2025-06-23