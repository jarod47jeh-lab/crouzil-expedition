/** Ajout à l'écran d'accueil : l'icône ouvre le lien personnel, pas la connexion de l'Espace Expédition */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const url = `/h/${encodeURIComponent((await params).token)}`;
  return Response.json(
    {
      name: "Mes heures Crouzil",
      short_name: "Mes heures",
      lang: "fr",
      id: url,
      start_url: url,
      scope: url,
      display: "standalone",
      background_color: "#f6f4f1",
      theme_color: "#ffffff",
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "private, max-age=3600" } },
  );
}
