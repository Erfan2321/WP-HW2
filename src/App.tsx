import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AppStateProvider } from './context/AppStateContext';
import { AllCardsPage } from './pages/AllCardsPage';
import { DeckCardsPage } from './pages/DeckCardsPage';
import { DecksPage } from './pages/DecksPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SettingsPage } from './pages/SettingsPage';
import { StudyPage } from './pages/StudyPage';
import { WrittenQuizPage } from './pages/WrittenQuizPage';

export function App() {
  return (
    <AppStateProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<DecksPage />} />
            <Route path="/decks/:deckId" element={<DeckCardsPage />} />
            <Route path="/study" element={<StudyPage />} />
            <Route path="/study/:deckId" element={<StudyPage />} />
            <Route path="/quiz/:deckId" element={<WrittenQuizPage />} />
            <Route path="/cards" element={<AllCardsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppStateProvider>
  );
}

export default App;
