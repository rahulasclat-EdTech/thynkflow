import { AppState } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import api from '../api/client'
import { createCallTracker } from './callTrackerCore'

const KEY = 'tf_call_queue'
const tracker = createCallTracker({
  load: async () => JSON.parse((await SecureStore.getItemAsync(KEY)) || '[]'),
  save: queue => SecureStore.setItemAsync(KEY, JSON.stringify(queue)),
  send: body => api.post('/calls', body),
})
AppState.addEventListener('change', state => tracker.appState(state))

// Call this just before opening the dialer.
export const trackCall = leadId => { if (leadId) tracker.start(leadId) }
