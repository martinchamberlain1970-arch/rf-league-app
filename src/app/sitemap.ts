import type { MetadataRoute } from "next";

const siteUrl = "https://www.rackandframe.app";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${siteUrl}/`,
      lastModified: new Date("2026-12-14"),
      changeFrequency: "weekly",
      priority: 1,
    },
    ...["league", "club", "install"].map((page) => ({
      url: `${siteUrl}/product/${page}`,
      lastModified: new Date("2026-12-14"),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];
}
