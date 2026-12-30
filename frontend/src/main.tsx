import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.tsx'
import { applyPreviewTheme } from './components/PreviewTheme'
import './index.css'

applyPreviewTheme()

const queryClient = new QueryClient({
  defaultOptions: {
    // Signups happen in Discord at any time; keep open pages fresh.
    queries: { refetchInterval: 15_000, staleTime: 5_000 },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
