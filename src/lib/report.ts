import { appAlert } from './appAlert';
import { REPORT_REASONS, submitReport, type ReportTarget } from '../services/reportService';

/** Báo cáo 1 tin nhắn: kèm mã tin + cuộc trò chuyện (server chưa có 2 cột này thì vẫn còn dòng đầu của `details`) */
export type ReportTargetWithMessage = ReportTarget & { messageId?: string; conversationId?: string };

/**
 * Hỏi lý do rồi gửi báo cáo. `what` = "ảnh này", "tin nhắn này", "@username"…
 * `onSent` chạy khi gửi xong (VD: ẩn ảnh vừa báo cáo khỏi Bảng tin).
 */
export function askReport(target: ReportTargetWithMessage, what: string, onSent?: () => void) {
  appAlert(`Báo cáo ${what}`, undefined, [
    ...REPORT_REASONS.map((r) => ({
      text: r.label,
      icon: 'flag-outline' as const,
      onPress: async () => {
        try {
          await submitReport(target, r.key);
          onSent?.();
          appAlert('Đã gửi báo cáo');
        } catch (e: any) {
          console.warn('Không gửi được báo cáo:', e?.message ?? e);
          appAlert('Không gửi được báo cáo');
        }
      },
    })),
    { text: 'Thôi', style: 'cancel' as const },
  ]);
}
