import Link from 'next/link';

export function Brand({ name = 'Slotted', href = '/' }: { name?: string; href?: string }) {
  return (
    <Link className="brand" href={href}>
      <span className="brand-mark" aria-hidden="true" />
      {name}
    </Link>
  );
}
