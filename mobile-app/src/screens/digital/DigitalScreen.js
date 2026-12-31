// The logged-in user's Digital Marketing tasks. Same API and rules as
// web-admin/src/components/dm/MyTasks.jsx; setup, allocation and reports stay on web.
import React, { useCallback, useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, ScrollView, RefreshControl, Modal, ActivityIndicator, Alert, Linking, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from '@react-navigation/native'
import api from '../../api/client'
import { useAuth } from '../../context/AuthContext'
import UserWise from './UserWise'

const TYPE_LABEL = { daily: 'Daily', weekly: 'Weekly', twice_weekly: 'Twice weekly', thrice_weekly: 'Thrice weekly', monthly: 'Monthly', as_required: 'As required' }
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const STATUSES = [['pending', 'Pending'], ['in_progress', 'In progress'], ['completed', 'Completed']]

const parse = s => new Date(`${s}T00:00:00Z`)
const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const mondayOf = s => addDays(s, -((parse(s).getUTCDay() + 6) % 7))
const fmtDay = s => { const d = parse(s); return `${['Sun', ...WEEKDAYS][d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` }
const doneQty = t => t.done_qty ?? (t.status === 'completed' ? t.qty : 0)
const schedule = a => a.weekdays?.length ? a.weekdays.map(d => WEEKDAYS[d - 1]).join(', ')
  : a.task_type === 'weekly' ? WEEKDAYS[a.weekday - 1]
  : a.task_type === 'daily' ? 'Mon – Sat'
  : a.task_type === 'monthly' ? '1st of month' : 'On set date'

function stateOf(t, today) {
  if (t.status === 'completed') return t.completed_date > t.due_date ? ['Done late', '#B45309', '#FEF3C7'] : ['Completed', '#15803D', '#DCFCE7']
  if (t.due_date < today) return ['Overdue', '#B91C1C', '#FEE2E2']
  if (t.due_date === today) return ['Due today', '#1D4ED8', '#DBEAFE']
  return ['Upcoming', '#475569', '#F1F5F9']
}

const Chip = ({ on, label, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[st.chip, on && st.chipOn]}>
    <Text style={[st.chipTxt, on && st.chipTxtOn]}>{label}</Text>
  </TouchableOpacity>
)

const Badge = ({ label, color, bg }) => (
  <View style={[st.badge, { backgroundColor: bg }]}><Text style={[st.badgeTxt, { color }]}>{label}</Text></View>
)

function UpdateModal({ task, today, onClose, onSaved }) {
  const [status, setStatus] = useState(task.status === 'pending' ? 'completed' : task.status)
  const [comment, setComment] = useState(task.comment || '')
  const [links, setLinks] = useState((task.links || []).join('\n'))
  const [qty, setQty] = useState(String(task.done_qty ?? task.qty))
  const [saving, setSaving] = useState(false)

  const send = async (path, body) => {
    setSaving(true)
    try { await api.patch(`/digital-marketing/instances/${task.id}${path}`, body); onSaved() }
    catch (e) { Alert.alert('Could not save', e.message) }
    finally { setSaving(false) }
  }
  const save = () => {
    if (status === 'completed' && !comment.trim()) return Alert.alert('Comment needed', 'Add a comment to mark the task completed')
    if (status === 'completed' && qty !== '' && Number(qty) < task.qty)
      return Alert.alert('Target not reached', `Target is ${task.qty}. Save as "In progress" until all are done.`)
    send('', { status, comment, done_qty: qty, links: links.split(/\s+/).filter(Boolean) })
  }

  // Weekly tasks can be moved to another day of the same week.
  const monday = mondayOf(task.original_due_date)
  const moves = task.task_type === 'weekly' && task.status !== 'completed'
    ? [0, 1, 2, 3, 4, 5].map(n => addDays(monday, n)).filter(d => d >= today && d !== task.due_date) : []

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={st.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={st.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 8 }}>
            <View style={st.row}>
              <Text style={[st.title, { flex: 1 }]}>{task.task_title}</Text>
              <TouchableOpacity onPress={onClose} hitSlop={10}><Ionicons name="close" size={22} color="#6B7280" /></TouchableOpacity>
            </View>
            <Text style={st.sub}>{task.project_name} · {task.category || 'Not set'} · {TYPE_LABEL[task.task_type]} · due {fmtDay(task.due_date)}</Text>
            {!!task.task_details && <Text style={st.details}>{task.task_details}</Text>}
            <Text style={st.label}>Completion status</Text>
            <View style={st.wrap}>{STATUSES.map(([k, l]) => <Chip key={k} label={l} on={status === k} onPress={() => setStatus(k)} />)}</View>
            <Text style={st.label}>Qty done (target {task.qty})</Text>
            <TextInput style={st.input} keyboardType="number-pad" value={qty} onChangeText={v => setQty(v.replace(/[^0-9]/g, ''))} />
            <Text style={st.label}>Comment{status === 'completed' ? ' *' : ''}</Text>
            <TextInput style={[st.input, st.area]} multiline maxLength={5000} value={comment} onChangeText={setComment} placeholder="What was done?" placeholderTextColor="#9CA3AF" />
            <Text style={st.label}>Links (one per line)</Text>
            <TextInput style={[st.input, st.area]} multiline autoCapitalize="none" autoCorrect={false} value={links} onChangeText={setLinks} placeholder="https://…" placeholderTextColor="#9CA3AF" />
            {moves.length > 0 && (
              <>
                <Text style={st.label}>Move to another day this week</Text>
                <View style={st.wrap}>{moves.map(d => <Chip key={d} label={fmtDay(d)} onPress={() => !saving && send('/reschedule', { due_date: d })} />)}</View>
              </>
            )}
            <TouchableOpacity style={[st.save, saving && { opacity: 0.6 }]} disabled={saving} onPress={save}>
              <Text style={st.saveTxt}>{saving ? 'Saving…' : 'Save'}</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

export default function DigitalScreen() {
  const { user } = useAuth()
  const isAdmin = user?.role_name === 'admin' || user?.role_id === 1
  const [mode, setMode] = useState('mine')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [view, setView] = useState('todo')
  const [project, setProject] = useState('')
  const [category, setCategory] = useState('')
  const [open, setOpen] = useState(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    try { setData(await api.get('/digital-marketing/my-tasks')); setError('') }
    catch (e) { setError(e.message || 'Could not load tasks') }
  }, [])
  useFocusEffect(useCallback(() => { load() }, [load]))
  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false) }

  const today = data?.today
  const all = data ? [...data.assigned, ...data.data] : []
  const projects = [...new Map(all.map(t => [String(t.project_id), t.project_name])).entries()]
  const categories = [...new Set(all.map(t => t.category).filter(Boolean))]
  const match = t => (!project || String(t.project_id) === project) && (!category || t.category === category)

  const rows = (data?.data || []).filter(match)
  const assigned = (data?.assigned || []).filter(match)
  const active = rows.filter(t => t.status !== 'completed')
  const dueNow = active.filter(t => t.due_date <= today)
  const overdue = active.filter(t => t.due_date < today)
  const done = rows.filter(t => t.status === 'completed').reverse()
  const end = data?.next_days[data.next_days.length - 1]
  const next = [...active.filter(t => t.due_date > today && t.due_date <= end), ...(data?.planned || []).filter(match)]
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.task_title.localeCompare(b.task_title))
  const later = active.filter(t => t.due_date > end)
  const missed = new Map((data?.repeats || []).map(r => [r.task_id, r.missed]))

  const card = t => {
    const [label, color, bg] = stateOf(t, today)
    const repeat = t.status !== 'completed' && missed.get(t.task_id)
    return (
      <TouchableOpacity key={t.id} style={[st.card, repeat && st.cardRepeat]} onPress={() => setOpen(t)}>
        <Text style={st.title}>{t.task_title}</Text>
        <Text style={st.sub}>{t.project_name} · {t.category || 'Not set'} · {TYPE_LABEL[t.task_type]}</Text>
        <Text style={st.sub}>Qty {doneQty(t)}/{t.qty} · due {fmtDay(t.due_date)}</Text>
        {!!t.comment && <Text style={st.comment}>{t.comment}</Text>}
        {(t.links || []).map((l, i) => <Text key={i} style={st.link} numberOfLines={1} onPress={() => Linking.openURL(l).catch(() => {})}>{l}</Text>)}
        <View style={[st.wrap, { marginTop: 8 }]}>
          <Badge label={label} color={color} bg={bg} />
          {t.status === 'in_progress' && <Badge label="In progress" color="#4338CA" bg="#E0E7FF" />}
          {!!repeat && <Badge label={`Repeat pending ×${repeat}`} color="#fff" bg="#DC2626" />}
        </View>
      </TouchableOpacity>
    )
  }
  // Future entries not yet created on the server, and allocations: read only.
  const info = (key, t, extra) => (
    <View key={key} style={st.card}>
      <Text style={st.title}>{t.task_title}</Text>
      <Text style={st.sub}>{t.project_name} · {t.category || 'Not set'} · {TYPE_LABEL[t.task_type]}</Text>
      <Text style={st.sub}>Qty {t.qty} · {extra}</Text>
    </View>
  )
  const section = (title, list, render) => list.length > 0 && (
    <View key={title} style={{ gap: 8 }}>
      <Text style={st.heading}>{title} ({list.length})</Text>
      {list.map(render)}
    </View>
  )
  const empty = text => <Text style={st.empty}>{text}</Text>

  return (
    <View style={st.screen}>
      <View style={st.header}>
        <Text style={st.headerTxt}>Digital Marketing</Text>
        {isAdmin && (
          <View style={[st.wrap, { marginTop: 8 }]}>
            <Chip label="My Tasks" on={mode === 'mine'} onPress={() => setMode('mine')} />
            <Chip label="User wise" on={mode === 'users'} onPress={() => setMode('users')} />
          </View>
        )}
      </View>
      {isAdmin && mode === 'users' ? <UserWise /> : <ScrollView contentContainerStyle={{ padding: 12, gap: 12 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        {!!error && (
          <TouchableOpacity onPress={load}><Text style={st.error}>{error} — tap to retry</Text></TouchableOpacity>
        )}
        {!data ? (!error && <ActivityIndicator color="#4F46E5" style={{ padding: 32 }} />) : (
          <>
            <View style={st.wrap}>
              {[['todo', 'Pending', dueNow.length], ['overdue', 'Overdue', overdue.length], ['next', 'Next 3 days', next.length],
                ['assigned', 'Assigned', assigned.length], ['done', 'Completed', done.length]].map(([key, label, n]) => (
                <TouchableOpacity key={label} style={[st.box, view === key && st.boxOn]} onPress={() => setView(key)}>
                  <Text style={[st.num, label === 'Overdue' && n > 0 && { color: '#DC2626' }]}>{n}</Text>
                  <Text style={st.sub}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {(projects.length > 1 || !!project) && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <Chip label="All projects" on={!project} onPress={() => setProject('')} />
                {projects.map(([id, name]) => <Chip key={id} label={name} on={project === id} onPress={() => setProject(id)} />)}
              </ScrollView>
            )}
            {(categories.length > 1 || !!category) && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <Chip label="All task types" on={!category} onPress={() => setCategory('')} />
                {categories.map(c => <Chip key={c} label={c} on={category === c} onPress={() => setCategory(c)} />)}
              </ScrollView>
            )}

            {view === 'todo' && (
              <>
                {!dueNow.length && empty('Nothing pending.')}
                {section('Today', dueNow.filter(t => t.due_date === today), card)}
                {section('Overdue', overdue, card)}
              </>
            )}
            {view === 'overdue' && (overdue.length ? section('Overdue', overdue, card) : empty('Nothing overdue.'))}
            {view === 'next' && (
              <>
                {!next.length && empty('Nothing due in the next 3 days.')}
                {[...new Set(next.map(t => t.due_date))].map(d =>
                  section(fmtDay(d), next.filter(t => t.due_date === d), t => t.id ? card(t) : info(t.key, t, `opens ${fmtDay(t.due_date)}`)))}
                {section('Later', later, card)}
              </>
            )}
            {view === 'assigned' && (assigned.length ? section('Assigned tasks', assigned, a => info(a.id, a, schedule(a))) : empty('No tasks assigned.'))}
            {view === 'done' && (done.length ? section('Completed (last 30 days)', done, card) : empty('Nothing completed in the last 30 days.'))}
          </>
        )}
      </ScrollView>}
      {open && <UpdateModal task={open} today={today} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load() }} />}
    </View>
  )
}

const st = StyleSheet.create({
  screen:    { flex: 1, backgroundColor: '#F9FAFB' },
  header:    { paddingHorizontal: 16, paddingTop: 52, paddingBottom: 12, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  headerTxt: { fontSize: 22, fontWeight: '800', color: '#111827' },
  wrap:      { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row:       { flexDirection: 'row', alignItems: 'center', gap: 8 },
  box:       { width: '31%', backgroundColor: '#fff', borderRadius: 12, padding: 10, borderWidth: 2, borderColor: 'transparent' },
  boxOn:     { borderColor: '#4F46E5' },
  num:       { fontSize: 20, fontWeight: '800', color: '#111827' },
  chip:      { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: '#F3F4F6' },
  chipOn:    { backgroundColor: '#4F46E5' },
  chipTxt:   { fontSize: 12, color: '#374151', fontWeight: '600' },
  chipTxtOn: { color: '#fff' },
  heading:   { fontSize: 14, fontWeight: '700', color: '#374151' },
  card:      { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#F3F4F6' },
  cardRepeat:{ borderColor: '#FCA5A5', backgroundColor: '#FFF5F5' },
  title:     { fontSize: 15, fontWeight: '700', color: '#111827' },
  sub:       { fontSize: 12, color: '#6B7280', marginTop: 2 },
  comment:   { fontSize: 13, color: '#374151', marginTop: 6 },
  link:      { fontSize: 12, color: '#2563EB', marginTop: 4 },
  badge:     { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  badgeTxt:  { fontSize: 11, fontWeight: '700' },
  empty:     { textAlign: 'center', color: '#6B7280', padding: 24 },
  error:     { color: '#DC2626', textAlign: 'center', padding: 12 },
  overlay:   { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet:     { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '90%' },
  details:   { fontSize: 13, color: '#4B5563', backgroundColor: '#F9FAFB', borderRadius: 8, padding: 10 },
  label:     { fontSize: 12, fontWeight: '700', color: '#374151', marginTop: 6 },
  input:     { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: '#111827' },
  area:      { minHeight: 70, textAlignVertical: 'top' },
  save:      { backgroundColor: '#4F46E5', borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 10 },
  saveTxt:   { color: '#fff', fontWeight: '700', fontSize: 15 },
})
