# Jetpack Compose 实现炫酷圆环进度条 — ProgressRateView

## 简介
在健康类 App 中，圆环进度条是展示运动、睡眠、身体年龄等数据的常见 UI 组件。本文将介绍如何使用 Jetpack Compose 的 Canvas 绘制一个带有渐变、发光和高光动画效果的炫酷圆环进度条。

## 组件效果
- 绿→青渐变圆弧进度
- 高光扫描动画（光斑沿圆弧流动）
- 末端发光圆点
- 中心数字 + 标签文案

## 完整源码

```kotlin
@Composable
private fun ProgressRateView(
    modifier: Modifier = Modifier,
    currentDays: Int = 0,
    targetDays: Int = 14,
) {
    val progress = (currentDays.toFloat() / targetDays.toFloat()).coerceIn(0f, 1f)
    val animatedProgress by animateFloatAsState(
        targetValue = progress,
        animationSpec = tween(durationMillis = 800),
        label = "physicalAgeProgress"
    )
    val infiniteTransition = rememberInfiniteTransition(label = "physicalAgeSweep")
    val sweepOffset by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2200, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "physicalAgeSweepOffset"
    )

    val startAngleDeg = 90f
    val ringSize = 88.dp
    val strokeWidth = 10.dp
    val highlightSweepDeg = 32f
    val context = LocalContext.current
    val bgBitmap = remember(R.mipmap.bg_ring_user_health_physical_age_progress) {
        android.graphics.BitmapFactory.decodeResource(
            context.resources,
            R.mipmap.bg_ring_user_health_physical_age_progress
        )
    }

    Box(
        modifier = modifier.size(ringSize),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val strokePx = strokeWidth.toPx()
            val inset = strokePx / 2f
            val arcSize = Size(size.width - strokePx, size.height - strokePx)
            val arcOffset = Offset(inset, inset)
            val centerX = size.width / 2f
            val centerY = size.height / 2f
            val outerRadius = arcSize.width / 2f
            val progressSweep = 360f * animatedProgress

            // 绘制背景图
            drawIntoCanvas { canvas ->
                bgBitmap?.let { bmp ->
                    val srcRect = android.graphics.Rect(0, 0, bmp.width, bmp.height)
                    val dstRect =
                        android.graphics.Rect(0, 0, size.width.toInt(), size.height.toInt())
                    canvas.nativeCanvas.drawBitmap(bmp, srcRect, dstRect, null)
                }
            }

            // 绘制底色圆弧
            drawArc(
                color = Color.White.copy(alpha = 0.15f),
                startAngle = 0f,
                sweepAngle = 360f,
                useCenter = false,
                topLeft = arcOffset,
                size = arcSize,
                style = Stroke(width = strokePx, cap = StrokeCap.Round)
            )

            if (animatedProgress > 0f) {
                val progressStop = (progressSweep / 360f).coerceIn(0f, 1f)
                val sweepBrush = Brush.sweepGradient(
                    0f to Color(0xFF95FF14),
                    progressStop to Color(0xFF6DFFE7),
                    1f to Color(0xFF95FF14),
                    center = Offset(centerX, centerY)
                )

                withTransform({
                    rotate(startAngleDeg, Offset(centerX, centerY))
                }) {
                    // 绘制渐变进度弧
                    drawArc(
                        brush = sweepBrush,
                        startAngle = 0f,
                        sweepAngle = progressSweep,
                        useCenter = false,
                        topLeft = arcOffset,
                        size = arcSize,
                        style = Stroke(width = strokePx, cap = StrokeCap.Round)
                    )

                    // 高光动画
                    val maxTravel = (progressSweep - highlightSweepDeg).coerceAtLeast(0f)
                    val highlightCenter = highlightSweepDeg / 2f + maxTravel * sweepOffset
                    val highlightHalfSweep = highlightSweepDeg / 2f
                    val pillStartAngle = highlightCenter - highlightHalfSweep

                    val highlightCenterRad = Math.toRadians(highlightCenter.toDouble())
                    val tangentAngleRad = highlightCenterRad + Math.PI / 2.0
                    val pillHalfLengthPx = (highlightSweepDeg.toDouble()
                        .let { Math.toRadians(it) }
                        .toFloat() * outerRadius) / 2f
                    val pillCenterX = centerX + outerRadius * cos(highlightCenterRad).toFloat()
                    val pillCenterY = centerY + outerRadius * sin(highlightCenterRad).toFloat()
                    val tangentDx = cos(tangentAngleRad).toFloat()
                    val tangentDy = sin(tangentAngleRad).toFloat()
                    val shineBrush = Brush.linearGradient(
                        colors = listOf(Color.White, Color.Transparent),
                        start = Offset(
                            pillCenterX + tangentDx * pillHalfLengthPx,
                            pillCenterY + tangentDy * pillHalfLengthPx
                        ),
                        end = Offset(
                            pillCenterX - tangentDx * pillHalfLengthPx,
                            pillCenterY - tangentDy * pillHalfLengthPx
                        )
                    )

                    // 绘制高光弧
                    drawArc(
                        brush = shineBrush,
                        startAngle = pillStartAngle,
                        sweepAngle = highlightSweepDeg,
                        useCenter = false,
                        topLeft = arcOffset,
                        size = arcSize,
                        style = Stroke(width = strokePx, cap = StrokeCap.Round)
                    )

                    // 发光效果
                    drawIntoCanvas { canvas ->
                        val paint = Paint().apply {
                            isAntiAlias = true
                            style = Paint.Style.STROKE
                            this.strokeWidth = strokePx
                            color = Color.White.toArgb()
                            maskFilter = BlurMaskFilter(
                                strokePx * 1.1f,
                                BlurMaskFilter.Blur.NORMAL
                            )
                        }
                        canvas.nativeCanvas.drawArc(
                            inset,
                            inset,
                            size.width - inset,
                            size.height - inset,
                            highlightCenter - highlightSweepDeg / 2f,
                            highlightSweepDeg,
                            false,
                            paint
                        )
                    }
                }

                // 末端发光圆点
                val endAngleDeg = startAngleDeg + progressSweep
                val endAngleRad = Math.toRadians(endAngleDeg.toDouble())
                val endX = centerX + outerRadius * cos(endAngleRad).toFloat()
                val endY = centerY + outerRadius * sin(endAngleRad).toFloat()
                val endDotRadius = strokePx * 0.7f

                drawCircle(
                    color = Color.White,
                    radius = endDotRadius * 1.1f,
                    center = Offset(endX, endY)
                )
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(Color(0xFF6DFFE7), Color(0xFF95FF14)),
                        center = Offset(endX, endY),
                        radius = endDotRadius * 0.78f
                    ),
                    radius = endDotRadius * 0.78f,
                    center = Offset(endX, endY)
                )
            }
        }

        // 中心文案
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            val fontFamily = FontFamily(
                Font(
                    resId = io.jagat.lite.modules.common.R.font.dela_gothic_one,
                    weight = FontWeight.SemiBold
                )
            )
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    text = if (currentDays > 0) currentDays.toString().padStart(2, '0') else "0",
                    utStyle = TextStyle.H2_Bold,
                    color = Color.White,
                    autoSize = TextAutoSize.StepBased(
                        minFontSize = 16.sp,
                        maxFontSize = 16.sp
                    ),
                    style = TextStyle(fontFamily = fontFamily)
                )
                Spacer(modifier = Modifier.width(2.dp))
                Text(
                    text = "/$targetDays",
                    utStyle = TextStyle.H7_SemiBold,
                    color = Color.White.copy(alpha = 0.6f),
                    autoSize = TextAutoSize.StepBased(
                        minFontSize = 10.sp,
                        maxFontSize = 10.sp
                    ),
                    style = TextStyle(fontFamily = fontFamily),
                    modifier = Modifier.padding(bottom = 4.dp)
                )
            }
            Text(
                text = "连续天数",
                utStyle = TextStyle.H7_SemiBold,
                color = Color.White.copy(alpha = 0.5f),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.align(Alignment.CenterHorizontally).padding(horizontal = 10.dp),
            )
        }
    }
}
```

## 实现原理

### 1. 进度动画
```kotlin
val animatedProgress by animateFloatAsState(
    targetValue = progress,
    animationSpec = tween(durationMillis = 800),
    label = "physicalAgeProgress"
)
```
- 使用 `animateFloatAsState` 实现进度值的平滑过渡
- `tween` 动画时长 800ms，缓入缓出

### 2. 高光扫描动画
```kotlin
val infiniteTransition = rememberInfiniteTransition(label = "physicalAgeSweep")
val sweepOffset by infiniteTransition.animateFloat(
    initialValue = 0f,
    targetValue = 1f,
    animationSpec = infiniteRepeatable(
        animation = tween(durationMillis = 2200, easing = LinearEasing),
        repeatMode = RepeatMode.Restart
    ),
    label = "physicalAgeSweepOffset"
)
```
- `rememberInfiniteTransition` 创建无限循环动画
- 高光位置 `sweepOffset` 从 0 到 1 循环，控制光斑沿圆弧流动

### 3. 渐变绘制
```kotlin
val sweepBrush = Brush.sweepGradient(
    0f to Color(0xFF95FF14),      // 绿色起点
    progressStop to Color(0xFF6DFFE7), // 青色终点
    1f to Color(0xFF95FF14),
    center = Offset(centerX, centerY)
)
```
- `Brush.sweepGradient` 实现扫描渐变效果
- 颜色从绿色过渡到青色

### 4. 高光效果计算
```kotlin
val highlightCenterRad = Math.toRadians(highlightCenter.toDouble())
val tangentAngleRad = highlightCenterRad + Math.PI / 2.0
val pillHalfLengthPx = (highlightSweepDeg.toDouble()
    .let { Math.toRadians(it) }
    .toFloat() * outerRadius) / 2f
```
- 通过三角函数计算高光中心位置
- 切线方向确定渐变方向
- 弧度转像素计算高光长度

### 5. 发光效果
```kotlin
val paint = Paint().apply {
    isAntiAlias = true
    style = Paint.Style.STROKE
    this.strokeWidth = strokePx
    color = Color.White.toArgb()
    maskFilter = BlurMaskFilter(
        strokePx * 1.1f,
        BlurMaskFilter.Blur.NORMAL
    )
}
```
- `BlurMaskFilter` 实现模糊发光效果
- `Blur.NORMAL` 模糊类型产生柔和光晕

### 6. 末端圆点
```kotlin
drawCircle(
    brush = Brush.radialGradient(
        colors = listOf(Color(0xFF6DFFE7), Color(0xFF95FF14)),
        center = Offset(endX, endY),
        radius = endDotRadius * 0.78f
    ),
    radius = endDotRadius * 0.78f,
    center = Offset(endX, endY)
)
```
- `Brush.radialGradient` 实现径向渐变圆点
- 白色外圈 + 绿青渐变内圈，增强视觉层次

## 技术亮点

1. **Canvas 自定义绘制**：完全使用 Compose Canvas 实现，性能优于传统 View
2. **动画组合**：进度动画 + 无限循环高光动画，层次丰富
3. **三角函数应用**：通过弧度计算精确控制高光位置和方向
4. **BlurMaskFilter**：原生 Paint 实现发光效果，与 Compose Canvas 无缝集成
5. **withTransform**：旋转变换使进度从 90°（底部）开始绘制

---

**作者**: JayQiu  
**创建时间**: 2025年  