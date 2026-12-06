import React from 'react'
import ReactDOM from 'react-dom/client'
import 'skytrack-ui/styles.css'
import './ui/styles/tailwind-utilities.css'
import './ui/styles/app.css'
import { App } from './App.tsx'

const rootElement = document.getElementById('root')
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  )
}
