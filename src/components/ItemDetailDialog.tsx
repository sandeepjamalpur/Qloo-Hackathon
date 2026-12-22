'use client';

import { useEffect, useState } from 'react';
import { summarizeCulturalItem, SummarizeCulturalItemOutput } from '@/ai/flows/summarize-cultural-item';
import { getPlaceFullGuide, type PlaceFullGuide } from '@/app/actions';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollArea } from '@/components/ui/scroll-area';
import type { CulturalItem } from '@/types';
import { useToast } from '@/hooks/use-toast';
import { Badge } from './ui/badge';
import { Progress } from './ui/progress';
import { ThumbsUp, ThumbsDown, MapPin, ExternalLink, Clock } from 'lucide-react';

interface ItemDetailDialogProps {
  item: CulturalItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const getSentimentColor = (score: number) => {
  if (score > 75) return 'text-green-500';
  if (score > 50) return 'text-yellow-500';
  return 'text-red-500';
};

export function ItemDetailDialog({ item, open, onOpenChange }: ItemDetailDialogProps) {
  const [analysis, setAnalysis] = useState<SummarizeCulturalItemOutput | null>(null);
  const [guide, setGuide] = useState<PlaceFullGuide | null>(null);
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const isDetailedOverview = item.category === 'Place' || item.category === 'Temple';
  const isTemple = item.category === 'Temple';

  useEffect(() => {
    if (!open) return;
    if (isDetailedOverview && guide) return;
    if (!isDetailedOverview && analysis) return;

    const loadDetails = async () => {
      setLoading(true);
      try {
        if (isDetailedOverview) {
          const guideRes = await getPlaceFullGuide(item.name, item.state);
          setGuide(guideRes);
        } else {
          const result = await summarizeCulturalItem({
            name: item.name,
            description: item.description,
            reviews: item.reviews,
          });
          setAnalysis(result);
        }
      } catch (error) {
        console.error(error);
        toast({
          variant: 'destructive',
          title: 'Error fetching details',
          description: 'Could not load live details for this item.',
        });
        onOpenChange(false);
      } finally {
        setLoading(false);
      }
    };
    loadDetails();
  }, [open, item, isDetailedOverview, analysis, guide, toast, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={isDetailedOverview ? 'sm:max-w-2xl max-h-[90vh]' : 'sm:max-w-md'}>
        <DialogHeader>
          <DialogTitle className="font-headline text-2xl flex items-center gap-2 flex-wrap">
            {item.name}
            {item.state && (
              <Badge variant="secondary" className="text-xs font-normal">
                {item.state}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription>
            {isDetailedOverview
              ? isTemple
                ? 'Detailed live temple overview, history, timings & architecture sourced from the web.'
                : 'Detailed live overview sourced directly from the web.'
              : 'Live cultural summary and sentiment analysis sourced from the web.'}
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className={isDetailedOverview ? 'max-h-[70vh] pr-4' : 'max-h-[65vh] pr-2'}>
          <div className="py-2 space-y-5">
            {loading ? (
              <div className="space-y-4">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              </div>
            ) : isDetailedOverview && guide ? (
              <div className="space-y-5">
                <div>
                  <h3 className="text-sm font-semibold text-muted-foreground mb-2">Overview</h3>
                  <p className="text-sm leading-relaxed whitespace-pre-line">{guide.overview}</p>
                </div>

                {isTemple && guide.timings && (
                  <div className="p-3.5 rounded-lg border bg-primary/5 border-primary/20">
                    <h3 className="text-sm font-semibold mb-1.5 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-primary" />
                      Opening & Closing Timings
                    </h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {guide.timings.text}
                    </p>
                    <a
                      href={guide.timings.searchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-primary font-medium hover:underline mt-2"
                    >
                      Verify latest darshan timings <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}

                {guide.highlights.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-muted-foreground mb-2">Quick Facts</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {guide.highlights.map((h) => (
                        <div key={h.label} className="p-2.5 rounded-lg border bg-muted/40">
                          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{h.label}</p>
                          <p className="text-sm font-medium mt-0.5 line-clamp-2">{h.value}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {guide.sections.length > 0 && (
                  <div className="space-y-3">
                    {guide.sections.map((sec) => (
                      <div key={sec.title} className="p-3.5 rounded-lg border bg-card">
                        <h4 className="font-semibold text-sm mb-1.5">{sec.title}</h4>
                        <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                          {sec.content}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-4 pt-2 border-t text-xs">
                  <a
                    href={guide.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-primary font-medium hover:underline"
                  >
                    <MapPin className="w-3.5 h-3.5" /> Open in Google Maps
                  </a>
                  {guide.officialUrl && (
                    <a
                      href={guide.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary font-medium hover:underline"
                    >
                      Official Website <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {guide.sourceUrl && (
                    <a
                      href={guide.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary font-medium hover:underline"
                    >
                      Read full Wikipedia article <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ) : analysis ? (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-muted-foreground mb-2">Live Summary</h3>
                  <p className="text-base leading-relaxed">{analysis.summary}</p>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-muted-foreground mb-2">Sentiment Analysis</h3>
                  <div className="flex items-center gap-4">
                    <div className={`text-3xl font-bold font-headline ${getSentimentColor(analysis.sentimentScore)}`}>
                      {analysis.sentimentScore}
                    </div>
                    <div className="w-full">
                      <Progress value={analysis.sentimentScore} className="h-3" />
                      <div className="flex justify-between text-xs text-muted-foreground mt-1">
                        <span>Negative</span>
                        <span>Positive</span>
                      </div>
                    </div>
                  </div>
                </div>

                {analysis.positiveThemes.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-muted-foreground mb-2 flex items-center gap-2">
                      <ThumbsUp className="w-4 h-4 text-green-500" />
                      What People Like
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {analysis.positiveThemes.map((theme) => (
                        <Badge key={theme} variant="outline" className="bg-green-100 dark:bg-green-900/50 border-green-300 dark:border-green-700">
                          {theme}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {analysis.negativeThemes.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-muted-foreground mb-2 flex items-center gap-2">
                      <ThumbsDown className="w-4 h-4 text-red-500" />
                      What People Criticize
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {analysis.negativeThemes.map((theme) => (
                        <Badge key={theme} variant="outline" className="bg-red-100 dark:bg-red-900/50 border-red-300 dark:border-red-700">
                          {theme}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
