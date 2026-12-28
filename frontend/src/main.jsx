import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/hanken-grotesk'
import './index.css'
import App from './App'
import { registerServiceWorker } from './lib/push'

ReactDOM.createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>)
if (import.meta.env.PROD) registerServiceWorker()
