# Jetpack Compose实现Banner轮播组件与页面指示器

## 简介
Banner轮播是移动应用中常见的UI组件，用于展示多张图片或内容卡片。本文将介绍如何使用Jetpack Compose实现一个功能完整的Banner轮播组件，包含无限循环、自动播放和动态页面指示器。

## 组件概述
本实现包含两个核心组件：
1. **BannerView** - 主轮播容器，支持无限循环、自动轮播
2. **PageIndicator** - 动态页面指示器，带有平滑动画效果

## 实现细节

### 1. 无限循环实现
通过巧妙的页码计算实现无限循环效果：
```kotlin
val startPage = remember(realCount) {
    if (isLoop) {
        val mid = Int.MAX_VALUE / 2
        mid - (mid % realCount)
    } else {
        0
    }
}
val pagerState = rememberPagerState(
    initialPage = startPage,
    pageCount = { if (isLoop) Int.MAX_VALUE else realCount }
)
```
- 使用`Int.MAX_VALUE`作为总页数，创建虚拟的无限列表
- 初始页码设置为中间值，确保可以双向滑动
- 实际显示时通过`page % realCount`获取真实数据索引

### 2. 自动轮播机制
使用`LaunchedEffect`和协程实现自动轮播：
```kotlin
LaunchedEffect(autoScroll, realCount) {
    if (!autoScroll || realCount <= 1) return@LaunchedEffect
    while (true) {
        delay(intervalMillis)
        if (pagerState.isScrollInProgress) {
            yield()
            continue
        }
        pagerState.animateScrollToPage(
            page = pagerState.currentPage + 1,
            animationSpec = tween(durationMillis = 450)
        )
    }
}
```
- 检测当前是否正在滑动，避免冲突
- 使用`animateScrollToPage`实现平滑过渡
- 可配置轮播间隔时间

### 3. 动态页面指示器
实现带有动画效果的页面指示器：
```kotlin
@Composable
fun PageIndicator(
    current: Int,
    total: Int,
    modifier: Modifier = Modifier,
    dotSize: Dp = 4.dp,
    activeWidth: Dp = 16.dp,
    spacing: Dp = 4.dp,
    activeColor: Color = Color.Black,
    inactiveColor: Color = Color.Black.copy(alpha = 0.35f),
) {
    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center
    ) {
        repeat(total) { index ->
            val isActive = index == current
            
            // 宽度动画：圆点 → 长条
            val animatedWidth by animateDpAsState(
                targetValue = if (isActive) activeWidth else dotSize,
                animationSpec = spring(
                    dampingRatio = Spring.DampingRatioMediumBouncy,
                    stiffness = Spring.StiffnessLow
                ),
                label = "indicator-width"
            )
            
            // 颜色动画
            val animatedColor by animateColorAsState(
                targetValue = if (isActive) activeColor else inactiveColor,
                animationSpec = tween(durationMillis = 300),
                label = "indicator-color"
            )
            
            Box(
                modifier = Modifier
                    .padding(horizontal = spacing / 2)
                    .height(dotSize)
                    .width(animatedWidth)
                    .clip(RoundedCornerShape(percent = 50))
                    .background(animatedColor)
            )
        }
    }
}
```
- 使用`animateDpAsState`实现宽度动画
- 使用`animateColorAsState`实现颜色过渡
- 采用弹簧动画效果，使指示器变化更自然

## 完整源码

### BannerView 组件

```kotlin
/**
 * Banner轮播视图组件
 * @param modifier 修饰符
 * @param items 数据列表
 * @param aspectRatio 宽高比，默认16:9
 * @param autoScroll 是否自动轮播
 * @param isShowIndicator 是否显示指示器
 * @param isLoop 是否无限循环
 * @param intervalMillis 轮播间隔时间（毫秒）
 * @param indicatorSpacing 指示器间距
 * @param indicatorSize 指示器大小
 * @param bannerPage 单个页面内容渲染
 */
@Composable
fun BannerView(
    modifier: Modifier = Modifier,
    items: List<Any>,
    aspectRatio: Float = 16f / 9f,
    autoScroll: Boolean = true,
    isShowIndicator: Boolean = true,
    isLoop: Boolean = true,
    intervalMillis: Long = 2000L,
    indicatorSpacing: Dp = 4.dp,
    indicatorSize: Dp = 4.dp,
    bannerPage: @Composable (item: Any) -> Unit,
) {
    val realCount = items.size

    val startPage = remember(realCount) {
        if (isLoop) {
            val mid = Int.MAX_VALUE / 2
            mid - (mid % realCount)
        } else {
            0
        }
    }
    val pagerState = rememberPagerState(
        initialPage = startPage,
        pageCount = { if (isLoop) Int.MAX_VALUE else realCount }
    )

    val flingBehavior = PagerDefaults.flingBehavior(state = pagerState)

    LaunchedEffect(autoScroll, realCount) {
        if (!autoScroll || realCount <= 1) return@LaunchedEffect
        while (true) {
            delay(intervalMillis)
            if (pagerState.isScrollInProgress) {
                yield()
                continue
            }
            pagerState.animateScrollToPage(
                page = pagerState.currentPage + 1,
                animationSpec = tween(durationMillis = 450)
            )
        }
    }

    HorizontalPager(
        state = pagerState,
        flingBehavior = flingBehavior,
        pageSpacing = 0.dp
    ) { page ->
        val item = items[page % realCount]
        bannerPage(item)
    }
    Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.BottomCenter) {
        if (isShowIndicator) {
            PageIndicator(
                current = pagerState.currentPage % realCount,
                total = realCount,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 8.dp),
                dotSize = indicatorSize,
                spacing = indicatorSpacing
            )
        }
    }
}
```

### PageIndicator 组件

```kotlin
@Composable
fun PageIndicator(
    current: Int,
    total: Int,
    modifier: Modifier = Modifier,
    dotSize: Dp = 4.dp,
    activeWidth: Dp = 16.dp,
    spacing: Dp = 4.dp,
    activeColor: Color = Color.Black,
    inactiveColor: Color = Color.Black.copy(alpha = 0.35f),
) {
    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center
    ) {
        repeat(total) { index ->
            val isActive = index == current

            val animatedWidth by animateDpAsState(
                targetValue = if (isActive) activeWidth else dotSize,
                animationSpec = spring(
                    dampingRatio = Spring.DampingRatioMediumBouncy,
                    stiffness = Spring.StiffnessLow
                ),
                label = "indicator-width"
            )

            val animatedColor by animateColorAsState(
                targetValue = if (isActive) activeColor else inactiveColor,
                animationSpec = tween(durationMillis = 300),
                label = "indicator-color"
            )

            Box(
                modifier = Modifier
                    .padding(horizontal = spacing / 2)
                    .height(dotSize)
                    .width(animatedWidth)
                    .clip(RoundedCornerShape(percent = 50))
                    .background(animatedColor)
            )
        }
    }
}
```

## 使用方法

### 基本用法
```kotlin
class PageIndicatorActivity : BaseComposeActivity() {
    @Composable
    override fun ComposeContent(modifier: Modifier) {
        val bannerItems = listOf(
            BannerData("Banner 1", Color(0xFF6200EE)),
            BannerData("Banner 2", Color(0xFF03DAC5)),
            BannerData("Banner 3", Color(0xFF018786))
        )
        
        BannerView(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            items = bannerItems,
            aspectRatio = 16f / 9f,
            autoScroll = true,
            isShowIndicator = true,
            isLoop = true,
            intervalMillis = 3000L,
            bannerPage = { item ->
                val data = item as BannerData
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(200.dp)
                        .background(data.color),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = data.title,
                        color = Color.White,
                        modifier = Modifier.padding(16.dp)
                    )
                }
            }
        )
    }
}

data class BannerData(
    val title: String,
    val color: Color
)
```

### 配置参数说明
| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| modifier | Modifier | Modifier | 修饰符 |
| items | List<Any> | - | 数据列表 |
| aspectRatio | Float | 16f/9f | 宽高比 |
| autoScroll | Boolean | true | 是否自动轮播 |
| isShowIndicator | Boolean | true | 是否显示指示器 |
| isLoop | Boolean | true | 是否无限循环 |
| intervalMillis | Long | 2000L | 轮播间隔时间（毫秒） |
| indicatorSpacing | Dp | 4.dp | 指示器间距 |
| indicatorSize | Dp | 4.dp | 指示器大小 |

## 技术亮点

1. **高性能无限循环**：使用数学计算而非实际数据复制，内存效率高
2. **流畅的动画体验**：结合弹簧动画和补间动画，用户体验佳
3. **高度可定制**：支持自定义指示器样式、轮播速度等参数
4. **类型安全**：使用泛型支持任意数据类型
5. **协程集成**：充分利用Kotlin协程处理异步操作

## 总结
本文介绍的Banner轮播组件展示了Jetpack Compose在构建复杂UI组件方面的强大能力。通过组合使用动画API、状态管理和协程，我们实现了一个功能完整、性能优良且高度可定制的轮播组件。该组件可以直接应用于实际项目中，也可根据需求进一步扩展功能。

---

**作者**: JayQiu  
**创建时间**: 2026年6月18日  
**项目**: ThreeHalfCompose