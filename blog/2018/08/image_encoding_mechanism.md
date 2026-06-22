# Android图片编码机制（Bitmap，Skia，libJpeg）

在公司遇到了对图片压缩保存的问题，发现这个问题还挺深，而且网上资料比较有限大多数的都是BitmapFactory的操作，而且在使用bitmap中 容易出现OOM，因此自己深入研究了一下，在此记录:

### 自己也有两个问题：
    1.为何Android图片压缩效率比IOS的底而且质量差？
    2.Android系统是如何编码压缩保存图片的？
### 解答
 1. 为什么Android的图片压缩质量要比iPhone的压缩质量差很多，这是因为Android底层犯的一个小错误：libjpeg。并且这个错误一直持续到了今天。libjpeg是广泛使用的开源JPEG图像库（参考 [http://en.wikipedia.org/wiki/Libjpeg](http://en.wikipedia.org/wiki/Libjpeg) ），安卓也依赖libjpeg来压缩图片。通过查看源码，我们会发现安卓并不是直接封装的libjpeg，而是基于了另一个叫Skia的开源项目（[http://en.wikipedia.org/wiki/Skia_Graphics_Engine](http://en.wikipedia.org/wiki/Skia_Graphics_Engine)）来作为的图像处理引擎。Skia是谷歌自己维 护着的一个大而全的引擎，各种图像处理功能均在其中予以实现，并且广泛的应用于谷歌自己和其它公司的产品中（如：Chrome、Firefox、 Android等）。Skia对libjpeg进行了良好的封装，基于这个引擎可以很方便为操作系统、浏览器等开发图像处理功能。 
        libjpeg在压缩图像时，有一个参数叫optimize_coding，关于这个参数，libjpeg.doc有如下解释：
 > boolean optimize_coding 
 >TRUE causes the compressor to compute optimal Huffman coding tables 
 > for the image. This requires an extra pass over the data and 
 > therefore costs a good deal of space and time. The default is 
 > FALSE, which tells the compressor to use the supplied or default 
 > Huffman tables. In most cases optimal tables save only a few percent 
 > of file size compared to the default tables. Note that when this is 
 > TRUE, you need not supply Huffman tables at all, and any you do 
 > supply will be overwritten.


 这段话大概的意思就是如果设置optimize_coding为TRUE，将会使得压缩图像过程中基于图像数据计算哈弗曼表（关于图片压缩中的哈弗曼表，请自行查阅相关资料），由于这个计算会显著消耗空间和时间，默认值被设置为FALSE。 
这段解释乍看起来没有任何问题，libjpeg的代码也经受了十多年的考验，健壮而高效。但很多人忽略了这一点，那就是，这段解释是十多年前写的，对于当 时的计算设备来说，空间和时间的消耗可能是显著的，但到今天，这似乎不应再是问题，相反，我们应该更多的考虑图片的品质（越来越好的显示技术）和图片的大 小（越来越依赖于云服务）。 
谷歌的Skia项目工程师们最终没有设置这个参数，optimize_coding在Skia中默认的等于了FALSE，这就意味着更差的图片质量和更大的图片文件，而压缩图片过程中所耗费的时间和空间其实反而是可以忽略不计的。那么，这个参数的影响究竟会有多大呢？ 
    经我们实测，使用相同的原始图片，分别设置optimize_coding=TRUE和FALSE进行压缩，想达到接近的图片质量（用Photoshop 放大到像素级逐块对比），FALSE时的图片大小大约是TRUE时的5-10倍。换句话说，如果我们想在FALSE和TRUE时压缩成相同大小的JPEG 图片，FALSE的品质将大大逊色于TRUE的（虽然品质很难量化，但我们不妨说成是差5-10倍）。 
我们又对Android和iOS进行了对比（均使用标准的JPEG压缩方法），两个系统都没有提供设置optimize_coding的接口（通过阅读源 码，我们已经知道Android是FALSE，iOS不详），当压缩相同的原始图片时，结果也是一样，iOS完胜。想要品质接近，文件大小就会差出 5-10倍，而如果要压缩出相同大小的文件，Android的压缩品质简直就是惨不忍睹。 
     结果说明，苹果很清楚optimize_coding参数和哈弗曼表的意义，这里需要特别指出，苹果使用的哈弗曼表算法与libjpeg（及我们后来自行 采用的libjpeg-turbo）不同，像素级可以看出区别，苹果似乎基于libjpeg又进行了进一步的优化，压缩出来的图片细节上更柔和、更平滑。
2.但是一谈到Android上的图片压缩保存，基本都会想到android.graphics.Bitmap这个类，它提供了一个非常方便（事实上也只有这一个）的方法：
public boolean compress ([Bitmap.CompressFormat](http://developer.android.com/reference/android/graphics/Bitmap.CompressFormat.html) format, int quality, [OutputStream](http://developer.android.com/reference/java/io/OutputStream.html) stream)

>public boolean compress(CompressFormat format, int quality, OutputStream stream) {
>      checkRecycled("Can't compress a recycled bitmap");
>      // do explicit check before calling the native method
>        if (stream == null) {
>            throw new NullPointerException();
>       }
>        if (quality < 0 || quality > 100) {
>            throw new IllegalArgumentException("quality must be 0..100");
>        }
>        Trace.traceBegin(Trace.TRACE_TAG_RESOURCES, "Bitmap.compress");
>        boolean result = nativeCompress(mFinalizer.mNativeBitmap, format.nativeInt,
>               quality, stream, new byte[WORKING_COMPRESS_STORAGE]);
>        Trace.traceEnd(Trace.TRACE_TAG_RESOURCES);
>        return result;
>    }
看来需要对libjpeg 进行深层的研究