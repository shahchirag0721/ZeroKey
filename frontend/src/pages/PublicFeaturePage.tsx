import { Navigate, useParams } from 'react-router-dom';
import { resolveFeatureSlugToDocsPath } from '@/lib/featureDocsRouting';

export default function PublicFeaturePage() {
  const { slug = '' } = useParams();
  return <Navigate to={resolveFeatureSlugToDocsPath(slug)} replace />;
}
