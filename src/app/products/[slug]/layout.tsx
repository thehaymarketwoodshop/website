import type { Metadata } from 'next';
import { fetchAllProducts, fetchProductByHandle, getProductImages } from '@/lib/shopifyClient';

interface Props {
  params: { slug: string };
}

// Metadata comes from Shopify (the same source the page renders), not the old placeholder
// list in src/data/products, which gave live products the title "Product Not Found".
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await fetchProductByHandle(params.slug).catch(() => null);

  if (!product) {
    return { title: 'Product Not Found', robots: { index: false } };
  }

  const description = (product.description || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const image = getProductImages(product)[0];

  return {
    title: product.title, // root layout template appends "| The Haymarket Woodshop"
    description,
    alternates: { canonical: `/products/${product.handle}` },
    openGraph: {
      title: `${product.title} | The Haymarket Woodshop`,
      description,
      type: 'website',
      images: image ? [{ url: image, alt: product.title }] : undefined,
    },
  };
}

// Pre-render current Shopify products; new ones still render on demand and revalidate every 60s.
export async function generateStaticParams() {
  const products = await fetchAllProducts().catch(() => []);
  return products.map((product) => ({ slug: product.handle }));
}

export default function ProductLayout({ children }: { children: React.ReactNode }) {
  return children;
}
