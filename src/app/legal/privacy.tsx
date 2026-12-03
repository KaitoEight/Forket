import { LegalDoc } from '@/components/LegalDoc';
import { PRIVACY } from '@/constants/legal';
import { pageMeta } from '@/lib/pageMeta';

export const generateMetadata = pageMeta(`${PRIVACY.title} · Forket`, PRIVACY.intro);

export default function PrivacyScreen() {
  return <LegalDoc doc={PRIVACY} />;
}
