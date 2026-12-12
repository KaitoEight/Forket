import ImageIO
import SwiftUI
import UIKit
import WidgetKit

// Widget Forket: ảnh check-in mới nhất của bạn bè, tự tải lại ~15 phút / lần kể cả khi app đang tắt.
// App ghi khoá widget + địa chỉ Supabase vào App Group (src/lib/widget.ios.ts),
// widget gọi RPC widget_feed (supabase/migrations/20261212000000_widget.sql).

private let appGroup = "group.com.flycody.forket"
private let refreshMinutes: Double = 15

// MARK: - Dữ liệu

struct FeedRow: Codable {
  let post_id: String
  let image_url: String
  let caption: String?
  let dish: String?
  let place_name: String?
  let author_name: String?
  let is_mine: Bool
  let created_at: String?
}

struct FeedItem {
  let postId: String
  let image: UIImage?
  let author: String
  let caption: String?
  let place: String?
  let isMine: Bool
  let createdAt: Date?
}

enum FeedState {
  case ok(FeedItem)
  case signedOut
  case empty
}

struct FeedEntry: TimelineEntry {
  let date: Date
  let state: FeedState
}

private func parseDate(_ value: String?) -> Date? {
  guard let value else { return nil }
  let withFraction = ISO8601DateFormatter()
  withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  if let d = withFraction.date(from: value) { return d }
  let plain = ISO8601DateFormatter()
  plain.formatOptions = [.withInternetDateTime]
  if let d = plain.date(from: value) { return d }
  // Postgres trả 6 chữ số thập phân: cắt bớt phần lẻ rồi thử lại
  if let dot = value.firstIndex(of: "."), let tz = value[dot...].firstIndex(where: { $0 == "+" || $0 == "-" || $0 == "Z" }) {
    return plain.date(from: String(value[..<dot]) + String(value[tz...]))
  }
  return nil
}

/// Thu nhỏ ảnh ngay khi giải mã (widget chỉ được dùng ~30 MB bộ nhớ)
private func downsample(_ data: Data, maxPixel: CGFloat) -> UIImage? {
  let options = [kCGImageSourceShouldCache: false] as CFDictionary
  guard let source = CGImageSourceCreateWithData(data as CFData, options) else { return nil }
  let thumbOptions = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceShouldCacheImmediately: true,
    kCGImageSourceThumbnailMaxPixelSize: maxPixel,
  ] as CFDictionary
  guard let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbOptions) else { return nil }
  return UIImage(cgImage: cg)
}

// Lần tải thành công gần nhất: mất mạng thì vẫn hiện ảnh cũ thay vì ô trống
private enum Cache {
  static var dir: URL? {
    FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
  }

  static func save(_ row: FeedRow, imageData: Data) {
    guard let dir else { return }
    try? imageData.write(to: dir.appendingPathComponent("widget-last.jpg"))
    if let json = try? JSONEncoder().encode(row) {
      try? json.write(to: dir.appendingPathComponent("widget-last.json"))
    }
  }

  static func load(maxPixel: CGFloat) -> FeedItem? {
    guard let dir,
          let json = try? Data(contentsOf: dir.appendingPathComponent("widget-last.json")),
          let row = try? JSONDecoder().decode(FeedRow.self, from: json),
          let data = try? Data(contentsOf: dir.appendingPathComponent("widget-last.jpg"))
    else { return nil }
    return makeItem(row, image: downsample(data, maxPixel: maxPixel))
  }
}

private func makeItem(_ row: FeedRow, image: UIImage?) -> FeedItem {
  FeedItem(
    postId: row.post_id,
    image: image,
    author: row.is_mine ? "Bạn" : (row.author_name ?? "Bạn bè"),
    caption: row.caption,
    place: row.place_name ?? row.dish,
    isMine: row.is_mine,
    createdAt: parseDate(row.created_at)
  )
}

private func cachedOrEmpty(maxPixel: CGFloat) -> FeedState {
  if let item = Cache.load(maxPixel: maxPixel) { return FeedState.ok(item) }
  return FeedState.empty
}

private func fetchState(maxPixel: CGFloat) async -> FeedState {
  let defaults = UserDefaults(suiteName: appGroup)
  guard let token = defaults?.string(forKey: "widgetToken"), !token.isEmpty,
        let base = defaults?.string(forKey: "supabaseUrl"),
        let anonKey = defaults?.string(forKey: "supabaseAnonKey"),
        let url = URL(string: "\(base)/rest/v1/rpc/widget_feed")
  else { return .signedOut }

  var request = URLRequest(url: url, timeoutInterval: 15)
  request.httpMethod = "POST"
  request.setValue("application/json", forHTTPHeaderField: "Content-Type")
  request.setValue(anonKey, forHTTPHeaderField: "apikey")
  request.setValue("Bearer \(anonKey)", forHTTPHeaderField: "Authorization")
  request.httpBody = try? JSONSerialization.data(withJSONObject: ["widget_token": token, "max_items": 1])

  do {
    let (data, response) = try await URLSession.shared.data(for: request)
    guard (response as? HTTPURLResponse)?.statusCode == 200 else {
      return cachedOrEmpty(maxPixel: maxPixel)
    }
    let rows = try JSONDecoder().decode([FeedRow].self, from: data)
    guard let row = rows.first, let imageURL = URL(string: row.image_url) else { return .empty }
    let (imageData, _) = try await URLSession.shared.data(from: imageURL)
    Cache.save(row, imageData: imageData)
    return .ok(makeItem(row, image: downsample(imageData, maxPixel: maxPixel)))
  } catch {
    return cachedOrEmpty(maxPixel: maxPixel)
  }
}

// MARK: - Timeline

struct Provider: TimelineProvider {
  func placeholder(in context: Context) -> FeedEntry {
    FeedEntry(date: Date(), state: .empty)
  }

  func getSnapshot(in context: Context, completion: @escaping (FeedEntry) -> Void) {
    let maxPixel = max(context.displaySize.width, context.displaySize.height) * 3
    if context.isPreview, let cached = Cache.load(maxPixel: maxPixel) {
      completion(FeedEntry(date: Date(), state: .ok(cached)))
      return
    }
    Task {
      completion(FeedEntry(date: Date(), state: await fetchState(maxPixel: maxPixel)))
    }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<FeedEntry>) -> Void) {
    let maxPixel = max(context.displaySize.width, context.displaySize.height) * 3
    Task {
      let entry = FeedEntry(date: Date(), state: await fetchState(maxPixel: maxPixel))
      let next = Date().addingTimeInterval(refreshMinutes * 60)
      completion(Timeline(entries: [entry], policy: .after(next)))
    }
  }
}

// MARK: - Giao diện

struct ForketWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let entry: FeedEntry

  var body: some View {
    switch entry.state {
    case .ok(let item):
      photo(item)
        .widgetURL(URL(string: "forket:///feed"))
        .containerBackground(for: .widget) { Color("paper") }
    case .signedOut:
      message(icon: "person.crop.circle", text: "Mở Forket để đăng nhập")
        .widgetURL(URL(string: "forket:///"))
        .containerBackground(for: .widget) { Color("paper") }
    case .empty:
      message(icon: "camera", text: "Chưa có ảnh nào")
        .widgetURL(URL(string: "forket:///camera"))
        .containerBackground(for: .widget) { Color("paper") }
    }
  }

  private func photo(_ item: FeedItem) -> some View {
    ZStack(alignment: .bottomLeading) {
      if let image = item.image {
        Image(uiImage: image)
          .resizable()
          .scaledToFill()
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .clipped()
      } else {
        Color("paper")
      }

      LinearGradient(
        colors: [.clear, .black.opacity(0.55)],
        startPoint: .center,
        endPoint: .bottom
      )

      VStack(alignment: .leading, spacing: 2) {
        if family != .systemSmall, let caption = item.caption, !caption.isEmpty {
          Text(caption)
            .font(.system(size: 15, weight: .semibold))
            .lineLimit(2)
        }
        HStack(spacing: 4) {
          Text(item.author).fontWeight(.bold)
          if let date = item.createdAt {
            Text("·")
            Text(date, style: .relative)
          }
        }
        .font(.system(size: 12))
        .lineLimit(1)
        if family != .systemSmall, let place = item.place, !place.isEmpty {
          Label(place, systemImage: "mappin.and.ellipse")
            .font(.system(size: 11, weight: .medium))
            .lineLimit(1)
        }
      }
      .foregroundStyle(.white)
      .shadow(color: .black.opacity(0.35), radius: 2, y: 1)
      .padding(12)
    }
  }

  private func message(icon: String, text: String) -> some View {
    VStack(spacing: 8) {
      Image(systemName: icon)
        .font(.system(size: 28, weight: .semibold))
        .foregroundStyle(Color("brand"))
      Text(text)
        .font(.system(size: 13, weight: .semibold))
        .foregroundStyle(Color("ink"))
        .multilineTextAlignment(.center)
    }
    .padding()
  }
}

// MARK: - Widget

@main
struct ForketWidget: Widget {
  let kind = "ForketWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: Provider()) { entry in
      ForketWidgetView(entry: entry)
    }
    .configurationDisplayName("Forket")
    .description("Ảnh mới nhất của bạn bè")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    .contentMarginsDisabled()
  }
}
