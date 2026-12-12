package expo.modules.foodmask

import android.graphics.Bitmap
import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream

/**
 * Tách món ăn (vật thể chính) khỏi nền bằng ML Kit Subject Segmentation.
 * Trả về ảnh mặt nạ PNG thang xám: trắng = món ăn, đen = nền.
 */
class FoodMaskModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FoodMask")

    Function("isSupported") { true }

    AsyncFunction("subjectMask") { uri: String, maxSize: Int, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(null)
        return@AsyncFunction
      }

      val image = try {
        InputImage.fromFilePath(context, Uri.parse(uri))
      } catch (e: Exception) {
        promise.resolve(null)
        return@AsyncFunction
      }

      val options = SubjectSegmenterOptions.Builder().enableForegroundConfidenceMask().build()
      val segmenter = SubjectSegmentation.getClient(options)

      segmenter.process(image)
        .addOnSuccessListener { result ->
          try {
            val mask = result.foregroundConfidenceMask
            if (mask == null) {
              promise.resolve(null)
              return@addOnSuccessListener
            }
            val w = image.width
            val h = image.height
            val pixels = IntArray(w * h)
            mask.rewind()
            for (i in 0 until w * h) {
              val v = (mask.get().coerceIn(0f, 1f) * 255).toInt()
              pixels[i] = (0xFF shl 24) or (v shl 16) or (v shl 8) or v
            }
            var bitmap = Bitmap.createBitmap(pixels, w, h, Bitmap.Config.ARGB_8888)
            val scale = minOf(1f, maxSize.toFloat() / maxOf(w, h))
            if (scale < 1f) {
              bitmap = Bitmap.createScaledBitmap(
                bitmap,
                (w * scale).toInt().coerceAtLeast(1),
                (h * scale).toInt().coerceAtLeast(1),
                true
              )
            }
            val file = File(context.cacheDir, "mask-${System.currentTimeMillis()}.png")
            FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            promise.resolve(
              mapOf("uri" to Uri.fromFile(file).toString(), "width" to bitmap.width, "height" to bitmap.height)
            )
          } catch (e: Exception) {
            promise.resolve(null)
          } finally {
            segmenter.close()
          }
        }
        .addOnFailureListener {
          // Model chưa tải xong (lần đầu) hoặc lỗi khác → app hiện "chưa tách được"
          promise.resolve(null)
          segmenter.close()
        }
    }
  }
}
