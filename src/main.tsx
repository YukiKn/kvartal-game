import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource-variable/geologica'
import './tokens.css'
import './styles.css'
import './auth.css'
import './stage.css'
import './theme.css'
import './ownership.css'
import App from './App.tsx'
import './field.css'
import './lobbies.css'
import './home.css'
import './club.css'
import './boardTable.css'
import './motion.css'

createRoot(document.getElementById('root')!).render(<App />)

