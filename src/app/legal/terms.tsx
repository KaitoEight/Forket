import { LegalDoc } from '@/components/LegalDoc';
import { TERMS } from '@/constants/legal';
import { pageMeta } from '@/lib/pageMeta';

export const generateMetadata = pageMeta(`${TERMS.title} · Forket`, TERMS.intro);

export default function TermsScreen() {
  return <LegalDoc doc={TERMS} />;
}
