import { Badge, Card, CardContent, CardHeader, CardTitle } from "@asr/ui";
import { ExternalLink, MapPin } from "lucide-react";

export function VenueMapEmbed({
  lat,
  lng,
  venueName,
  address,
  title,
}: {
  lat: string | number | null | undefined;
  lng: string | number | null | undefined;
  venueName: string;
  address?: string | null;
  title: string;
}) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) {
    return null;
  }
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
    return null;
  }

  const yandexUrl = `https://yandex.uz/maps/?pt=${lngNum},${latNum}&z=16&l=map`;
  const googleUrl = `https://www.google.com/maps/search/?api=1&query=${latNum},${lngNum}`;
  const yandexWidgetUrl = `https://yandex.uz/map-widget/v1/?ll=${lngNum}%2C${latNum}&z=16&pt=${lngNum}%2C${latNum},pm2rdm`;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-lg">
            <MapPin className="h-5 w-5 text-primary" aria-hidden="true" />
            {title}
          </CardTitle>
          {address ? (
            <p className="text-sm text-muted-foreground">{address}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={yandexUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Yandex Maps
          </a>
          <a
            href={googleUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Google Maps
          </a>
        </div>
      </CardHeader>
      <CardContent>
        <div className="relative overflow-hidden rounded-lg border border-border bg-muted">
          <iframe
            title={`${venueName} map`}
            src={yandexWidgetUrl}
            loading="lazy"
            className="h-72 w-full border-0"
            allowFullScreen
          />
          <Badge variant="outline" className="absolute bottom-2 left-2 bg-card/90">
            {latNum.toFixed(5)}, {lngNum.toFixed(5)}
          </Badge>
        </div>
      </CardContent>
    </Card>
  );
}
