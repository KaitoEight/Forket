import { requireUserId } from '../lib/auth';
import { setupError } from '../lib/setupError';
import { supabase } from '../lib/supabase';

export type ReportReason = 'spam' | 'harassment' | 'inappropriate' | 'other';

export const REPORT_REASONS: { key: ReportReason; label: string }[] = [
  { key: 'spam', label: 'Spam, quảng cáo' },
  { key: 'harassment', label: 'Quấy rối, xúc phạm' },
  { key: 'inappropriate', label: 'Nội dung không phù hợp' },
  { key: 'other', label: 'Lý do khác' },
];

export type ReportTarget = {
  userId?: string | null;
  postId?: string | null;
  commentId?: string | null;
  /** Nội dung bị báo cáo (VD: chữ / link ảnh của tin nhắn) để quản trị viên xem lại */
  details?: string | null;
  /** Tin nhắn bị báo cáo (và cuộc trò chuyện chứa nó) */
  messageId?: string;
  conversationId?: string;
};

export async function submitReport(target: ReportTarget, reason: ReportReason) {
  const me = await requireUserId();
  const row: Record<string, unknown> = {
    reporter_id: me,
    target_user: target.userId ?? null,
    post_id: target.postId ?? null,
    comment_id: target.commentId ?? null,
    details: target.details?.trim().slice(0, 500) || null,
    reason,
  };
  const withMessage = !!(target.messageId || target.conversationId);
  if (target.messageId) row.message_id = target.messageId;
  if (target.conversationId) row.conversation_id = target.conversationId;
  let { error } = await supabase.from('reports').insert(row);
  // Server chưa có cột message_id / conversation_id → gửi lại không kèm 2 cột đó
  if (error && withMessage && (error.code === '42703' || error.code === 'PGRST204')) {
    delete row.message_id;
    delete row.conversation_id;
    ({ error } = await supabase.from('reports').insert(row));
  }
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') {
      throw setupError('Server chưa bật báo cáo: hãy chạy file SQL 20261114030000_reports_limits.sql trong Supabase.');
    }
    throw new Error(error.message);
  }
}
