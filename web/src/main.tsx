import './touch.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { DeviceGate } from './components/DeviceGate'

const root = createRoot(document.getElementById('root')!)
root.render(
  <DeviceGate>
    <App />
  </DeviceGate>,
)
