export interface Deck {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface DeckStats {
  totalCards: number;
  dueCards: number;
  nearestReviewAt: number | null;
}
