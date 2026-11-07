// A link to a page Dimroom doesn't have: say so plainly and offer the way back.
import { NotFound } from '@/components/ui';

export default function Missing() {
  return <NotFound message="This page isn't in Dimroom." />;
}
