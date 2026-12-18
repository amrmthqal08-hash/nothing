export interface QuizPreferences {
  familySlug?: string;
  preferredNoteSlugs: string[];
  gender?: 'men' | 'women' | 'unisex' | 'any';
  occasion?: string;
  maxBudgetSar?: number;
  originStyle?: 'oriental' | 'french' | 'fusion' | 'any';
}

export interface QuizCandidateProduct {
  id: number;
  slug: string;
  familySlug: string;
  gender: string;
  originStyle: string;
  occasionTags: string;
  noteSlugs: string[];
  minPriceSar: number;
  inStock: boolean;
}

export interface ScoredRecommendation<T extends QuizCandidateProduct> {
  product: T;
  score: number;
  matchedReasons: string[];
}

export function rankQuizRecommendations<T extends QuizCandidateProduct>(
  candidates: T[],
  prefs: QuizPreferences,
  limit = 4,
): ScoredRecommendation<T>[] {
  const available = candidates.filter((c) => c.inStock);

  const scored: ScoredRecommendation<T>[] = available.map((product) => {
    let score = 0;
    const matchedReasons: string[] = [];

    if (prefs.familySlug && product.familySlug === prefs.familySlug) {
      score += 35;
      matchedReasons.push(`family:${prefs.familySlug}`);
    }

    if (prefs.preferredNoteSlugs.length > 0) {
      const overlap = prefs.preferredNoteSlugs.filter((n) => product.noteSlugs.includes(n));
      if (overlap.length > 0) {
        score += overlap.length * 18;
        matchedReasons.push(...overlap.map((n) => `note:${n}`));
      }
    }

    if (prefs.gender && prefs.gender !== 'any') {
      if (product.gender === prefs.gender) {
        score += 20;
        matchedReasons.push(`gender:${prefs.gender}`);
      } else if (product.gender === 'unisex') {
        score += 10;
      }
    }

    if (prefs.originStyle && prefs.originStyle !== 'any') {
      if (product.originStyle === prefs.originStyle) {
        score += 18;
        matchedReasons.push(`style:${prefs.originStyle}`);
      }
    }

    if (prefs.occasion) {
      const tags = product.occasionTags.split(',').map((t) => t.trim().toLowerCase());
      if (tags.includes(prefs.occasion.toLowerCase())) {
        score += 15;
        matchedReasons.push(`occasion:${prefs.occasion}`);
      }
    }

    if (prefs.maxBudgetSar && prefs.maxBudgetSar > 0) {
      if (product.minPriceSar <= prefs.maxBudgetSar) {
        score += 15;
        matchedReasons.push('within_budget');
      } else {
        score -= 10;
      }
    }

    return { product, score, matchedReasons };
  });

  return scored
    .sort((a, b) => b.score - a.score || a.product.minPriceSar - b.product.minPriceSar)
    .slice(0, limit);
}
