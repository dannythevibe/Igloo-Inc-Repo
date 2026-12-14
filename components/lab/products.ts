/**
 * Products shown in the lab's project ring. The coin rolls past them in order.
 * Placeholder data: replace names, pitches, statuses, links and colors with the
 * real TOS Labs products. Add or remove entries freely; the ring, scroll length
 * and camera path all adapt to the count.
 */
export type ProductStatus = "Live" | "Beta" | "In the lab";

export type Product = {
  name: string;
  pitch: string;
  status: ProductStatus;
  href: string;
  /** Accent color for the product's screen. */
  color: string;
};

export const products: Product[] = [
  {
    name: "Thaddeus",
    pitch: "One-line pitch for Thaddeus goes here.",
    status: "Beta",
    href: "#",
    color: "#2b4bff",
  },
  {
    name: "Product Two",
    pitch: "One-line pitch for this product goes here.",
    status: "Live",
    href: "#",
    color: "#ff5a1f",
  },
  {
    name: "Product Three",
    pitch: "One-line pitch for this product goes here.",
    status: "In the lab",
    href: "#",
    color: "#14b87a",
  },
  {
    name: "Product Four",
    pitch: "One-line pitch for this product goes here.",
    status: "Live",
    href: "#",
    color: "#c9a227",
  },
  {
    name: "Product Five",
    pitch: "One-line pitch for this product goes here.",
    status: "Beta",
    href: "#",
    color: "#b03cff",
  },
  {
    name: "Product Six",
    pitch: "One-line pitch for this product goes here.",
    status: "In the lab",
    href: "#",
    color: "#e8e6df",
  },
];
