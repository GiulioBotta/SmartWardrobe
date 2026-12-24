'use client';

import { Bot, Calendar, Edit3, Layers, Zap } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Badge } from '@/components/ui/badge';
import type { OutfitSource } from '@/lib/hooks/use-outfits';

export function SourceBadge({ source }: { source: OutfitSource }) {
  const t = useTranslations('constants.outfitSources');
  const config: Record<OutfitSource, { icon: typeof Calendar; label: string }> = {
    scheduled: {
      icon: Calendar,
      label: t('scheduled'),
    },
    on_demand: {
      icon: Zap,
      label: t('onDemand'),
    },
    manual: {
      icon: Edit3,
      label: t('manual'),
    },
    pairing: {
      icon: Layers,
      label: t('pairing'),
    },
    external: {
      icon: Bot,
      label: t('external'),
    },
  };

  const { icon: Icon, label } = config[source];

  return (
    <Badge variant="outline" className="font-medium text-muted-foreground">
      <Icon className="h-3 w-3 mr-1" />
      {label}
    </Badge>
  );
}
