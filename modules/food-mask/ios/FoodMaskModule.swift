import CoreImage
import ExpoModulesCore
import UIKit
import Vision

/// Tách món ăn (vật thể chính) khỏi nền bằng Vision (iOS 17+).
/// Trả về ảnh mặt nạ PNG thang xám: trắng = món ăn, đen = nền.
public class FoodMaskModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FoodMask")

    Function("isSupported") { () -> Bool in
      #if targetEnvironment(simulator)
        return false // Vision tách nền cần Neural Engine, Simulator không chạy được
      #else
        if #available(iOS 17.0, *) { return true }
        return false
      #endif
    }

    AsyncFunction("subjectMask") { (uri: String, maxSize: Int) -> [String: Any]? in
      guard #available(iOS 17.0, *) else { return nil }
      guard let url = URL(string: uri) else { return nil }

      let handler = VNImageRequestHandler(url: url, options: [:])
      let request = VNGenerateForegroundInstanceMaskRequest()
      try handler.perform([request])
      guard let observation = request.results?.first, !observation.allInstances.isEmpty else { return nil }

      let buffer = try observation.generateScaledMaskForImage(forInstances: observation.allInstances, from: handler)
      var mask = CIImage(cvPixelBuffer: buffer)
      let longest = max(mask.extent.width, mask.extent.height)
      let scale = min(1, CGFloat(maxSize) / longest)
      if scale < 1 {
        mask = mask.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
      }

      let context = CIContext()
      guard let cgImage = context.createCGImage(mask, from: mask.extent),
            let data = UIImage(cgImage: cgImage).pngData() else { return nil }

      let file = FileManager.default.temporaryDirectory
        .appendingPathComponent("mask-\(UUID().uuidString).png")
      try data.write(to: file)
      return ["uri": file.absoluteString, "width": cgImage.width, "height": cgImage.height]
    }
  }
}
