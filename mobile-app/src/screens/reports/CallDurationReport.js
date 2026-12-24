import React, { useCallback, useState } from 'react'
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import api from '../../api/client'

// Keep in step with web-admin/src/utils/callBuckets.js.
const BUCKETS = [
  { key: 'lt1',  label: '< 1 min',     test: s => s < 60 },
  { key: '1to3', label: '1 – 3 min',   test: s => s >= 60 && s < 180 },
  { key: '3to5', label: '3 – 5 min',   test: s => s >= 180 && s < 300 },
  { key: 'gt5',  label: '5 min +',     test: s => s >= 300 },
  { key: 'none', label: 'Not captured', test: () => false },
]
const bucketOf = s => s === null || s === undefined ? 'none' : BUCKETS.find(b => b.test(s)).key
const mmss = s => s === null || s === undefined ? '—' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const dayIST = (back = 0) => new Date(Date.now() + 5.5 * 3600000 - back * 86400000).toISOString().slice(0, 10)
const PRESETS = [
  { key: 'today', label: 'Today',      range: () => [dayIST(), dayIST()] },
  { key: 'yest',  label: 'Yesterday',  range: () => [dayIST(1), dayIST(1)] },
  { key: 'week',  label: 'Last 7 days', range: () => [dayIST(6), dayIST()] },
  { key: 'month', label: 'This month', range: () => [`${dayIST().slice(0, 7)}-01`, dayIST()] },
]

export default function CallDurationReport({ isAdmin, openLead }) {
  const [preset, setPreset] = useState('today')
  const [bucket, setBucket] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setRows(null); setError('')
    const [from, to] = PRESETS.find(p => p.key === preset).range()
    try { const r = await api.get(`/calls/report?from=${from}&to=${to}`); setRows(r.data || []) }
    catch (e) { setError(e.message); setRows([]) }
  }, [preset])
  useFocusEffect(useCallback(() => { load() }, [load]))

  const all = rows || []
  const count = key => key ? all.filter(r => bucketOf(r.duration_sec) === key).length : all.length
  const list = all.filter(r => !bucket || bucketOf(r.duration_sec) === bucket)
  const agents = [...new Set(all.map(r => r.agent_name))]

  return (
    <View style={{ gap: 10 }}>
      <View style={st.wrap}>
        {PRESETS.map(p => (
          <TouchableOpacity key={p.key} onPress={() => setPreset(p.key)} style={[st.chip, preset === p.key && st.chipOn]}>
            <Text style={[st.chipTxt, preset === p.key && st.chipTxtOn]}>{p.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {!!error && <Text style={{ color: '#DC2626' }}>{error}</Text>}
      {rows === null ? <ActivityIndicator color="#4F46E5" style={{ padding: 24 }} /> : (
        <>
          <View style={st.wrap}>
            {[{ key: '', label: 'All calls' }, ...BUCKETS].map(b => (
              <TouchableOpacity key={b.key} onPress={() => setBucket(b.key)} style={[st.box, bucket === b.key && st.boxOn]}>
                <Text style={st.num}>{count(b.key)}</Text>
                <Text style={st.sub}>{b.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {isAdmin && agents.map(name => {
            const mine = all.filter(r => r.agent_name === name)
            return (
              <View key={name} style={st.card}>
                <Text style={st.title}>{name} · {mine.length} call(s)</Text>
                <Text style={st.sub}>{BUCKETS.map(b => `${b.label}: ${mine.filter(r => bucketOf(r.duration_sec) === b.key).length}`).join('   ')}</Text>
              </View>
            )
          })}
          {list.map(r => (
            <TouchableOpacity key={r.id} style={st.card} onPress={() => openLead(r)}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={[st.title, { flex: 1 }]}>{r.school_name || r.contact_name || r.phone}</Text>
                <Text style={st.title}>{mmss(r.duration_sec)}</Text>
              </View>
              <Text style={st.sub}>{r.call_date} {r.call_time}{isAdmin ? ` · ${r.agent_name}` : ''}</Text>
              {!!r.remark && <Text style={{ fontSize: 13, color: '#374151', marginTop: 4 }}>{r.remark}</Text>}
            </TouchableOpacity>
          ))}
          {!list.length && !error && <Text style={[st.sub, { textAlign: 'center', padding: 20 }]}>No calls to show.</Text>}
        </>
      )}
    </View>
  )
}

const st = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: '#F3F4F6' },
  chipOn: { backgroundColor: '#4F46E5' },
  chipTxt: { fontSize: 12, color: '#374151', fontWeight: '600' },
  chipTxtOn: { color: '#fff' },
  box: { width: '31%', backgroundColor: '#fff', borderRadius: 12, padding: 10, borderWidth: 2, borderColor: 'transparent' },
  boxOn: { borderColor: '#4F46E5' },
  num: { fontSize: 20, fontWeight: '800', color: '#111827' },
  sub: { fontSize: 11, color: '#6B7280', marginTop: 2 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 12 },
  title: { fontSize: 14, fontWeight: '700', color: '#111827' },
})
