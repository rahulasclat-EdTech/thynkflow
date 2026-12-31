import { AppState } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import api from '../api/client'
import { createCallTracker } from './callTrackerCore'

const KEY = 'tf_call_queue'
const tracker = createCallTracker({
  load: async () => JSON.parse((await SecureStore.getItemAsync(KEY)) || 'null'),
  save: state => SecureStore.setItemAsync(KEY, JSON.stringify(state)),
  send: body => api.post('/calls', body),
})
AppState.addEventListener('change', state => tracker.appState(state))
// Opening the app is not a "change": finish a call cut off by the phone closing
// the app, and send anything still waiting.
tracker.appState(AppState.currentState)

// Call this just before opening the dialer.
export const trackCall = leadId => { if (leadId) tracker.start(leadId) }
