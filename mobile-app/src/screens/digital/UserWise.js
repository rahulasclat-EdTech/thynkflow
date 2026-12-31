// Admin: who is allocated what, per user and project, broken up by frequency.
// Keep in step with web-admin/src/components/dm/UserSummary.jsx.
import React, { useCallback, useState } from 'react'
import { View, Text, TouchableOpacity, ScrollView, RefreshControl, ActivityIndicator, StyleSheet } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import api from '../../api/client'

const FREQ = [['daily', 'Daily'], ['weekly', 'Weekly'], ['twice_weekly', 'Twice weekly'], ['thrice_weekly', 'Thrice weekly'], ['monthly', 'Monthly'], ['as_required', 'As required']]

const by = (list, key) => {
  const map = new Map()
  for (const a of list) map.set(a[key], [...(map.get(a[key]) || []), a])
  return [...map.entries()]
}
const breakup = list => FREQ.map(([k, label]) => [label, list.filter(a => a.task_type === k).length])
  .filter(([, n]) => n).map(([label, n]) => `${label}: ${n}`).join('   ')

export default function UserWise() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [user, setUser] = useState('')
  const [open, setOpen] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api.get('/digital-marketing/assignments')
      setRows(r.data.filter(a => a.live)); setError('')
    } catch (e) { setError(e.message || 'Could not load') }
  }, [])
  useFocusEffect(useCallback(() => { load() }, [load]))
  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false) }

  return (
    <ScrollView contentContainerStyle={{ padding: 12, gap: 12 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      {!!error && <TouchableOpacity onPress={load}><Text style={st.error}>{error} — tap to retry</Text></TouchableOpacity>}
      {!rows ? (!error && <ActivityIndicator color="#4F46E5" style={{ padding: 32 }} />) : (
        <>
          {!rows.length && <Text style={st.empty}>No tasks allocated.</Text>}
          {by(rows, 'user_id').map(([id, list]) => (
            <View key={id} style={st.card}>
              <TouchableOpacity onPress={() => { setUser(user === id ? '' : id); setOpen('') }}>
                <View style={st.row}>
                  <Text style={st.title}>{user === id ? '▾' : '▸'} {list[0].user_name}</Text>
                  <Text style={st.title}>{list.length} task(s)</Text>
                </View>
                <Text style={st.sub}>{breakup(list)}</Text>
              </TouchableOpacity>
              {user === id && by(list, 'project_name').map(([project, tasks]) => (
                <View key={project} style={st.project}>
                  <TouchableOpacity onPress={() => setOpen(open === project ? '' : project)}>
                    <View style={st.row}>
                      <Text style={st.name}>{open === project ? '▾' : '▸'} {project}</Text>
                      <Text style={st.name}>{tasks.length}</Text>
                    </View>
                    <Text style={st.sub}>{breakup(tasks)}</Text>
                  </TouchableOpacity>
                  {open === project && FREQ.filter(([k]) => tasks.some(a => a.task_type === k)).map(([k, label]) => (
                    <View key={k} style={{ marginTop: 8 }}>
                      <Text style={st.freq}>{label}</Text>
                      {tasks.filter(a => a.task_type === k).map(a => (
                        <Text key={a.id} style={st.task}>{a.task_title}<Text style={st.sub}>  {a.category || 'Not set'} · Qty {a.qty}</Text></Text>
                      ))}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          ))}
        </>
      )}
    </ScrollView>
  )
}

const st = StyleSheet.create({
  card:    { backgroundColor: '#fff', borderRadius: 12, padding: 12 },
  row:     { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  title:   { fontSize: 15, fontWeight: '700', color: '#111827' },
  name:    { fontSize: 14, fontWeight: '600', color: '#4338CA', flexShrink: 1 },
  sub:     { fontSize: 12, color: '#6B7280', marginTop: 2 },
  project: { borderTopWidth: 1, borderTopColor: '#F3F4F6', marginTop: 10, paddingTop: 10 },
  freq:    { fontSize: 11, fontWeight: '800', color: '#6B7280', textTransform: 'uppercase' },
  task:    { fontSize: 13, color: '#111827', marginTop: 3 },
  empty:   { textAlign: 'center', color: '#6B7280', padding: 24 },
  error:   { color: '#DC2626', textAlign: 'center', padding: 12 },
})
