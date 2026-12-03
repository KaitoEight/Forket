import { LegalDoc } from '@/components/LegalDoc';
import { SUPPORT } from '@/constants/legal';
import { pageMeta } from '@/lib/pageMeta';

export const generateMetadata = pageMeta('Hỗ trợ · Forket', 'Liên hệ, báo cáo vi phạm, quên mật khẩu và xoá tài khoản Forket.');

export default function SupportScreen() {
  return <LegalDoc doc={SUPPORT} />;
}
