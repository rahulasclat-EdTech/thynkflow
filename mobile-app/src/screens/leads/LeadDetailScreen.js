// mobile-app/src/screens/leads/LeadDetailScreen.js
import React, { useEffect, useState, useRef } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, TextInput,
  ActivityIndicator, StyleSheet, Linking, Alert, Modal, AppState
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { trackCall } from '../../utils/callTracker'
import api from '../../api/client'
import { useAuth } from '../../context/AuthContext'
import COLORS from '../../utils/colors'
import CalendarPicker from '../../components/CalendarPicker'
import LeadFormModal from '../../components/LeadFormModal'

const STATUS_COLORS = {
  new:            { bg:'#DBEAFE', text:'#1E40AF' },
  hot:            { bg:'#FEE2E2', text:'#991B1B' },
  warm:           { bg:'#FFEDD5', text:'#9A3412' },
  cold:           { bg:'#F3F4F6', text:'#374151' },
  converted:      { bg:'#DCFCE7', text:'#166534' },
  not_interested: { bg:'#F3F4F6', text:'#6B7280' },
  call_back:      { bg:'#EDE9FE', text:'#5B21B6' },
}
const _MOB_FB = [
  { bg:'#FCE7F3', text:'#9D174D' },{ bg:'#ECFDF5', text:'#065F46' },
  { bg:'#FFF7ED', text:'#9A3412' },{ bg:'#F0F9FF', text:'#0369A1' },
  { bg:'#FAF5FF', text:'#6B21A8' },{ bg:'#FEFCE8', text:'#854D0E' },
]
let _mFbIdx = 0
function getMobStatusColor(key) {
  if (STATUS_COLORS[key]) return STATUS_COLORS[key]
  const c = _MOB_FB[_mFbIdx % _MOB_FB.length]; _mFbIdx++
  STATUS_COLORS[key] = c; return c
}
function applyMobStatusColors(items) {
  items.forEach(s => {
    const k = typeof s === 'string' ? s : s.key
    if (k && !STATUS_COLORS[k] && s.color)
      STATUS_COLORS[k] = { bg: s.color + '28', text: s.color }
  })
}
// ALL_STATUSES kept for backward compat — will grow as settings are applied
let ALL_STATUSES = Object.keys(STATUS_COLORS)
const COMM_ICONS   = { call:'call', whatsapp:'logo-whatsapp', email:'mail' }
const COMM_COLORS  = { call:'#16A34A', whatsapp:'#15803D', email:'#1D4ED8' }

export default function LeadDetailScreen({ route, navigation }) {
  const { lead: initialLead } = route.params || {}
  const { user } = useAuth()
  const [lead, setLead]               = useState(initialLead)
  const [products, setProducts]       = useState([])
  const [agents, setAgents]           = useState([])
  const [tab, setTab]                 = useState('info')
  const [editingProduct, setEditingProduct] = useState(false)
  const [productForm, setProductForm] = useState({ product_id:'', product_detail:'' })
  const [savingProduct, setSavingProduct] = useState(false)
  const [commLogs, setCommLogs]       = useState([])
  const [commLoading, setCommLoading] = useState(false)
  const [commNote, setCommNote]       = useState('')
  const [commType, setCommType]       = useState('call')
  const [savingComm, setSavingComm]   = useState(false)
  const [showCal, setShowCal]         = useState(false)
  const [followUpDate, setFollowUpDate] = useState('')
  const [pushingSchool, setPushingSchool] = useState(false)
  const [showEdit, setShowEdit]       = useState(false)

  // Post-call detection
  const appStateRef = useRef(AppState.currentState)
  const didCall = useRef(false)
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (appStateRef.current.match(/inactive|background/) && next === 'active' && didCall.current) {
        didCall.current = false; setTab('comms')
      }
      appStateRef.current = next
    })
    return () => sub.remove()
  }, [])

  // Fetch the FULL lead record by id, always. Entry points like the Leads
  // list already pass a fully-populated lead object, but others — Daily
  // Call report, Status Change report, follow-up cards — construct a
  // partial lead object with only a handful of fields (name, phone,
  // status…). Rendering straight off that partial object is why Info,
  // Product, Comms & Assign all appeared blank when opened from Reports.
  // Fetching by id here and merging over whatever was passed in fixes
  // every entry point at once instead of patching each call site.
  useEffect(() => {
    if (!initialLead?.id) return
    api.get(`/leads/${initialLead.id}`)
      .then(r => {
        const full = r.data?.data || r.data
        if (full && full.id) setLead(prev => ({ ...prev, ...full }))
      })
      .catch(() => {}) // keep the partial data we already have on failure
  }, [initialLead?.id])

  useEffect(() => {
    Promise.all([api.get('/products/active'), api.get('/chat/users'), api.get('/settings')]).then(([p, u, s]) => {
      setProducts(p.data?.data || p.data || [])
      setAgents(Array.isArray(u.data?.data) ? u.data.data : (Array.isArray(u.data) ? u.data : []))
      const sData = s.data?.data || s.data || {}
      const sts = sData.lead_status || sData.statuses || []
      if (sts.length) { applyMobStatusColors(sts); ALL_STATUSES = sts.map(s2 => typeof s2==='string'?s2:s2.key) }
    }).catch(()=>{})
  }, [])

  useEffect(() => {
    if (lead) {
      setProductForm({product_id:String(lead.product_id||''), product_detail:lead.product_detail||''})
      fetchCommLogs()
    }
  }, [lead?.id])

  const fetchCommLogs = async () => {
    if (!lead?.id) return
    setCommLoading(true)
    try { const r = await api.get(`/leads/${lead.id}/communications`); setCommLogs(r.data?.data||r.data||[]) }
    catch {} finally { setCommLoading(false) }
  }

  const updateLeadType = async (lt) => {
    try {
      await api.put(`/leads/${lead.id}`, { ...lead, lead_type: lt })
      setLead(p=>({...p, lead_type: lt}))
    } catch(e) { Alert.alert('Error', e.message) }
  }

  const updateSchoolName = async (name) => {
    if (name === (lead.school_name||'')) return
    try {
      await api.put(`/leads/${lead.id}`, { ...lead, school_name: name })
      setLead(p=>({...p, school_name: name}))
    } catch(e) { Alert.alert('Error', e.message) }
  }

  const updateStatus = async (st) => {
    try { await api.patch(`/leads/${lead.id}/status`,{status:st}); setLead(p=>({...p,status:st})) }
    catch(e) { Alert.alert('Error',e.message) }
  }

  const createSchoolInRegistration = async () => {
    setPushingSchool(true)
    try {
      const r = await api.get(`/leads/${lead.id}/registration-link`)
      const data = r.data?.data || r.data || {}
      Linking.openURL(data.url)
    } catch (e) {
      Alert.alert('Could not open registration form', e.message || 'Something went wrong')
    } finally {
      setPushingSchool(false)
    }
  }

  const saveProduct = async () => {
    if (!productForm.product_id) return Alert.alert('Select a product first')
    setSavingProduct(true)
    try {
      await api.patch(`/leads/${lead.id}/product`, productForm)
      setLead(p=>({...p,...productForm})); setEditingProduct(false)
      Alert.alert('✅','Product updated successfully')
    } catch(e) { Alert.alert('Error',e.message) }
    finally { setSavingProduct(false) }
  }

  const logComm = async (type, note='') => {
    setSavingComm(true)
    try {
      await api.post(`/leads/${lead.id}/communications`,{type,direction:'outbound',note:note||commNote||'',auto:!commNote})
      if (followUpDate && type==='call') {
        await api.post('/followups',{lead_id:lead.id,follow_up_date:followUpDate,notes:commNote||''}).catch(()=>{})
        setFollowUpDate('')
      }
      setCommNote(''); fetchCommLogs()
    } catch(e) { Alert.alert('Error',e.message) }
    finally { setSavingComm(false) }
  }

  const handleCall = () => {
    const phone=(lead?.phone||'').replace(/\s+/g,'')
    if (!phone) return Alert.alert('No phone number')
    didCall.current = true
    trackCall(lead.id)
    Linking.openURL(`tel:${phone}`)
    logComm('call', commNote||'Call from lead detail')
  }

  const handleWhatsApp = () => {
    const p=(lead?.phone||'').replace(/[^0-9]/g,'')
    if (!p) return Alert.alert('No phone number')
    Linking.openURL(`https://wa.me/${p.startsWith('91')?p:'91'+p}`)
    logComm('whatsapp', commNote||'WhatsApp from lead detail')
  }

  const handleEmail = () => {
    if (!lead?.email) return Alert.alert('No email address')
    Linking.openURL(`mailto:${lead.email}`)
    logComm('email', commNote||'Email from lead detail')
  }

  const canDeleteLead = user?.role_id === 1 || user?.role_name === 'admin' || (!!lead?.assigned_to && lead.assigned_to === user?.id)
  const deleteThisLead = () => {
    const label = lead.name || lead.contact_name || lead.school_name || lead.phone
    Alert.alert('Delete lead',
      `Delete “${label}”?\n\nIt will be removed from Leads, Dashboard and Reports and kept in Deleted Leads.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: async () => {
          try {
            await api.delete(`/leads/${lead.id}`)
            Alert.alert('Deleted', 'Lead moved to Deleted Leads', [{ text: 'OK', onPress: () => navigation.goBack() }])
          } catch (e) { Alert.alert('Error', e.message || 'Could not delete lead') }
        } },
      ])
  }

  const assignToAgent = async (agentId) => {
    try {
      await api.put(`/leads/${lead.id}`,{...lead,assigned_to:agentId})
      setLead(p=>({...p,assigned_to:agentId}))
      Alert.alert('✅',`Lead assigned to ${agents.find(a=>a.id===agentId)?.name||'agent'}`)
    } catch(e) { Alert.alert('Error',e.message) }
  }

  if (!lead) return <View style={s.center}><Text>No lead data</Text></View>

  const sc = getMobStatusColor(lead.status)
  const productName = products.find(p=>p.id===parseInt(lead.product_id))?.name

  return (
    <View style={s.container}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={()=>navigation.goBack()} style={{padding:4}}>
          <Ionicons name="arrow-back" size={22} color="#111827" />
        </TouchableOpacity>
        <View style={{flex:1}}>
          <Text style={s.hName} numberOfLines={1}>{lead.name||lead.contact_name}</Text>
          <Text style={s.hPhone}>{lead.phone}</Text>
        </View>
        <View style={[s.sBadge,{backgroundColor:sc.bg}]}>
          <Text style={[s.sBadgeText,{color:sc.text}]}>{lead.status?.replace(/_/g,' ')}</Text>
        </View>
        <TouchableOpacity onPress={()=>setShowEdit(true)} style={{padding:6,marginLeft:6}}>
          <Ionicons name="pencil" size={18} color="#4F46E5" />
        </TouchableOpacity>
        {canDeleteLead && (
          <TouchableOpacity onPress={deleteThisLead} style={{padding:6}}>
            <Ionicons name="trash-outline" size={18} color="#DC2626" />
          </TouchableOpacity>
        )}
      </View>

      {/* Quick actions */}
      <View style={s.quickBar}>
        <TouchableOpacity style={s.qBtn} onPress={handleCall}>
          <Ionicons name="call" size={18} color="#16A34A"/><Text style={[s.qTxt,{color:'#16A34A'}]}>Call</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.qBtn} onPress={handleWhatsApp}>
          <Ionicons name="logo-whatsapp" size={18} color="#15803D"/><Text style={[s.qTxt,{color:'#15803D'}]}>WhatsApp</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.qBtn} onPress={handleEmail}>
          <Ionicons name="mail" size={18} color="#1D4ED8"/><Text style={[s.qTxt,{color:'#1D4ED8'}]}>Email</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.qBtn} onPress={()=>navigation.navigate('PostCall',{lead})}>
          <Ionicons name="create-outline" size={18} color="#7C3AED"/><Text style={[s.qTxt,{color:'#7C3AED'}]}>Post-call</Text>
        </TouchableOpacity>
      </View>

      {/* Tabs - compact horizontal */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabBar}>
        {[['info','ℹ️ Info'],['product','📦 Product'],['comms','💬 Comms'],['assign','👤 Assign']].map(([key,label])=>(
          <TouchableOpacity key={key} onPress={()=>setTab(key)}
            style={[s.tab, tab===key && s.tabActive]}>
            <Text style={[s.tabTxt, tab===key && s.tabTxtActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView style={{flex:1}} contentContainerStyle={{padding:14,paddingBottom:40}}>

        {/* ── INFO TAB ─────────────────────────────── */}
        {tab==='info' && <View style={{gap:8}}>
          {[['Lead Type',lead.lead_type||'—'],['School / Org',lead.school_name||'—'],
            ['Email',lead.email||'—'],['City',lead.city||'—'],['Source',lead.source||'—'],
            ['Assigned To',lead.agent_name||'—'],['Remark',lead.admin_remark||'—'],
            ['Creation Note',lead.creation_comment||'—']].map(([l,v])=>(
            <View key={l} style={s.infoCard}>
              <Text style={s.infoLbl}>{l}</Text>
              <Text style={s.infoVal}>{v}</Text>
            </View>
          ))}
          <View style={s.section}>
            <Text style={s.secTitle}>Update Status</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {ALL_STATUSES.map(st=>{
                const c=getMobStatusColor(st);const active=lead.status===st
                return <TouchableOpacity key={st} onPress={()=>updateStatus(st)}
                  style={[s.stChip,{backgroundColor:active?c.text:c.bg}]}>
                  <Text style={[s.stChipText,{color:active?'#fff':c.text}]}>{st.replace(/_/g,' ')}</Text>
                </TouchableOpacity>
              })}
            </ScrollView>
          </View>

          {/* Open Registration form — pre-filled with this consultant's curated link */}
          {lead.status === 'converted' && (
            <View style={s.section}>
              <Text style={s.secTitle}>Thynk Registration</Text>
              <TouchableOpacity
                disabled={pushingSchool}
                onPress={createSchoolInRegistration}
                style={{ flexDirection:'row', alignItems:'center', justifyContent:'center', gap:8,
                         padding:12, borderRadius:10, backgroundColor: pushingSchool ? '#A5B4FC' : '#4F46E5' }}>
                {pushingSchool
                  ? <ActivityIndicator color="#fff" />
                  : <Ionicons name="school-outline" size={18} color="#fff" />}
                <Text style={{ color:'#fff', fontWeight:'700' }}>
                  {pushingSchool ? 'Opening…' : 'Create School in Registration'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Lead Type */}
          <View style={s.section}>
            <Text style={s.secTitle}>Lead Type</Text>
            <View style={{flexDirection:'row',gap:8}}>
              {['B2B','B2C'].map(lt=>(
                <TouchableOpacity key={lt} onPress={()=>updateLeadType(lt)}
                  style={{flex:1,padding:10,borderRadius:10,borderWidth:2,alignItems:'center',
                    borderColor:lead.lead_type===lt?'#4F46E5':'#E5E7EB',
                    backgroundColor:lead.lead_type===lt?'#4F46E5':'#fff'}}>
                  <Text style={{fontWeight:'700',color:lead.lead_type===lt?'#fff':'#374151'}}>{lt}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* School Name */}
          <View style={s.section}>
            <Text style={s.secTitle}>School / Organisation</Text>
            <TextInput
              defaultValue={lead.school_name||''}
              onEndEditing={e=>updateSchoolName(e.nativeEvent.text)}
              placeholder="Enter school or company name"
              placeholderTextColor="#9CA3AF"
              style={s.input} />
          </View>
        </View>}

        {/* ── PRODUCT TAB ───────────────────────────── */}
        {tab==='product' && <View style={{gap:10}}>
          {/* Current product display */}
          <View style={s.prodDisplay}>
            <View style={{flex:1}}>
              <Text style={s.prodLabel}>Currently Assigned</Text>
              {productName
                ? <><Text style={s.prodName}>{productName}</Text>
                    {lead.product_detail ? <Text style={s.prodDetail}>{lead.product_detail}</Text> : null}</>
                : <Text style={{color:'#9CA3AF',fontStyle:'italic',fontSize:14}}>No product assigned yet</Text>
              }
            </View>
          </View>

          {/* Product selection dropdown */}
          <View style={s.section}>
            <Text style={s.secTitle}>{productName ? '✏️ Change Product' : '➕ Assign Product'}</Text>
            <Text style={s.secHint}>Select from the list below</Text>
            <View style={s.dropdownWrap}>
              <TouchableOpacity style={[s.dropdownItem, !productForm.product_id && s.dropdownItemActive]}
                onPress={() => setProductForm(f=>({...f,product_id:''}))}>
                <Text style={[s.dropdownText, !productForm.product_id && s.dropdownTextActive]}>— Remove product —</Text>
                {!productForm.product_id && <Ionicons name="checkmark" size={16} color="#4F46E5" />}
              </TouchableOpacity>
              {products.map(p => {
                const sel = productForm.product_id === String(p.id)
                return (
                  <TouchableOpacity key={p.id} style={[s.dropdownItem, sel && s.dropdownItemActive]}
                    onPress={() => setProductForm(f=>({...f,product_id:String(p.id)}))}>
                    <View style={{flex:1}}>
                      <Text style={[s.dropdownText, sel && s.dropdownTextActive]}>{p.name}</Text>
                      <Text style={s.dropdownSub}>{p.type} · ₹{p.per_closure_earning} per closure</Text>
                    </View>
                    {sel && <Ionicons name="checkmark" size={16} color="#4F46E5" />}
                  </TouchableOpacity>
                )
              })}
            </View>
            {productForm.product_id && (
              <TextInput value={productForm.product_detail}
                onChangeText={t=>setProductForm(f=>({...f,product_detail:t}))}
                placeholder="Product notes e.g. 6-month plan, April batch…"
                style={[s.input,{marginTop:10}]} multiline placeholderTextColor="#9CA3AF" />
            )}
            <TouchableOpacity style={[s.saveBtn,{marginTop:10},savingProduct&&{opacity:0.5}]}
              onPress={saveProduct} disabled={savingProduct}>
              <Text style={s.saveBtnText}>{savingProduct?'Saving…':'Save Product'}</Text>
            </TouchableOpacity>
          </View>
        </View>}

        {/* ── COMMS TAB ─────────────────────────────── */}
        {tab==='comms' && <View style={{gap:12}}>
          <View style={s.section}>
            <Text style={s.secTitle}>Add Note</Text>
            <TextInput value={commNote} onChangeText={setCommNote}
              placeholder="Discussion notes…"
              style={[s.input,{minHeight:80,textAlignVertical:'top',marginBottom:8}]}
              multiline placeholderTextColor="#9CA3AF" />
            <TouchableOpacity onPress={()=>setShowCal(true)} style={s.dateBtn}>
              <Ionicons name="calendar-outline" size={16} color="#4F46E5" />
              <Text style={[{flex:1,fontSize:13,color:'#9CA3AF'},followUpDate&&{color:'#111827',fontWeight:'600'}]}>
                {followUpDate||'Add follow-up date (optional)'}
              </Text>
            </TouchableOpacity>
          </View>
          <View style={s.commBtns}>
            <TouchableOpacity style={[s.cBtn,{backgroundColor:'#DCFCE7',borderColor:'#86EFAC'}]} onPress={handleCall}>
              <Ionicons name="call" size={22} color="#16A34A" />
              <Text style={[s.cBtnTxt,{color:'#16A34A'}]}>Call</Text>
              <Text style={s.cBtnSub}>Logs auto</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.cBtn,{backgroundColor:'#DCFCE7',borderColor:'#6EE7B7'}]} onPress={handleWhatsApp}>
              <Ionicons name="logo-whatsapp" size={22} color="#15803D" />
              <Text style={[s.cBtnTxt,{color:'#15803D'}]}>WhatsApp</Text>
              <Text style={s.cBtnSub}>Logs auto</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.cBtn,{backgroundColor:'#DBEAFE',borderColor:'#93C5FD'}]} onPress={handleEmail}>
              <Ionicons name="mail" size={22} color="#1D4ED8" />
              <Text style={[s.cBtnTxt,{color:'#1D4ED8'}]}>Email</Text>
              <Text style={s.cBtnSub}>Logs auto</Text>
            </TouchableOpacity>
          </View>
          <View style={s.section}>
            <Text style={s.secTitle}>Manual Log</Text>
            <View style={{flexDirection:'row',gap:8,marginBottom:8}}>
              {['call','whatsapp','email'].map(t=>(
                <TouchableOpacity key={t} onPress={()=>setCommType(t)}
                  style={[s.tChip, commType===t&&{backgroundColor:'#4F46E5'}]}>
                  <Ionicons name={COMM_ICONS[t]} size={13} color={commType===t?'#fff':'#374151'} />
                  <Text style={[{fontSize:11,fontWeight:'600',textTransform:'capitalize',color:'#374151'},commType===t&&{color:'#fff'}]}>{t}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={[s.saveBtn,(!commNote.trim()||savingComm)&&{opacity:0.4}]}
              onPress={()=>logComm(commType)} disabled={!commNote.trim()||savingComm}>
              <Text style={s.saveBtnText}>{savingComm?'Logging…':'Log This'}</Text>
            </TouchableOpacity>
          </View>
          <Text style={[s.secTitle,{marginTop:4}]}>Activity Log</Text>
          {commLoading ? <ActivityIndicator color={COLORS.primary} style={{padding:20}} />
            : commLogs.length===0
              ? <View style={{alignItems:'center',padding:24,backgroundColor:'#fff',borderRadius:12}}>
                  <Text style={{color:'#9CA3AF'}}>No communications logged yet</Text>
                </View>
              : commLogs.map(log=>{
                  const color=COMM_COLORS[log.type]||'#374151'
                  return (
                    <View key={log.id} style={[s.logItem,{borderLeftColor:color}]}>
                      <View style={{flexDirection:'row',alignItems:'center',gap:6,marginBottom:3}}>
                        <Ionicons name={COMM_ICONS[log.type]||'chatbubble'} size={13} color={color} />
                        <Text style={{fontSize:12,fontWeight:'700',color,flex:1,textTransform:'capitalize'}}>
                          {log.type} · {log.direction}
                        </Text>
                        <Text style={{fontSize:11,color:'#9CA3AF'}}>
                          {log.created_at?new Date(log.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short'}):''}
                        </Text>
                      </View>
                      {log.note?<Text style={{fontSize:13,color:'#374151'}}>{log.note}</Text>:null}
                      <Text style={{fontSize:11,color:'#9CA3AF',marginTop:2}}>by {log.agent_name}</Text>
                    </View>
                  )
                })}
        </View>}

        {/* ── ASSIGN TAB ────────────────────────────── */}
        {tab==='assign' && <View style={{gap:10}}>
          <Text style={s.secTitle}>Reassign this lead to another team member</Text>
          <Text style={{fontSize:12,color:'#9CA3AF',marginTop:-4,marginBottom:4}}>
            Full lead history will be preserved after reassignment
          </Text>
          <View style={s.dropdownWrap}>
            {agents.map(agent => {
              const isCurrent = lead.assigned_to === agent.id
              return (
                <TouchableOpacity key={agent.id}
                  style={[s.dropdownItem, isCurrent && s.dropdownItemActive]}
                  onPress={() => !isCurrent && assignToAgent(agent.id)}>
                  <View style={[s.agentDot, {backgroundColor: isCurrent ? '#4F46E5' : '#9CA3AF'}]}>
                    <Text style={{color:'#fff',fontSize:12,fontWeight:'700'}}>{agent.name?.charAt(0)?.toUpperCase()}</Text>
                  </View>
                  <View style={{flex:1}}>
                    <Text style={[s.dropdownText, isCurrent && s.dropdownTextActive]}>
                      {agent.name}
                    </Text>
                    <Text style={s.dropdownSub}>{agent.role_name || 'agent'} · {agent.email}</Text>
                  </View>
                  {isCurrent
                    ? <View style={{flexDirection:'row',alignItems:'center',gap:4}}>
                        <Ionicons name="checkmark-circle" size={18} color="#4F46E5" />
                        <Text style={{fontSize:11,color:'#4F46E5',fontWeight:'600'}}>Current</Text>
                      </View>
                    : <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
                  }
                </TouchableOpacity>
              )
            })}
          </View>
        </View>}
      </ScrollView>

      {/* In-place overlay rather than <Modal> — keeps this screen's touch
          handling consistent with the other Update flows and avoids any
          RN Modal window-teardown edge cases after closing the calendar. */}
      {showCal && (
        <View style={{position:'absolute',top:0,left:0,right:0,bottom:0,backgroundColor:'rgba(0,0,0,0.5)',alignItems:'center',justifyContent:'center',zIndex:999,elevation:999}}>
          <CalendarPicker value={followUpDate} onChange={d=>{setFollowUpDate(d);setShowCal(false)}} onClose={()=>setShowCal(false)} />
        </View>
      )}

      <LeadFormModal visible={showEdit} editLead={lead} onClose={()=>setShowEdit(false)}
        products={products} agents={agents}
        onSave={()=>{
          // Re-fetch the full lead so every tab (Info/Product/Assign)
          // reflects whatever just changed in the edit form.
          api.get(`/leads/${lead.id}`).then(r => {
            const full = r.data?.data || r.data
            if (full && full.id) setLead(prev => ({ ...prev, ...full }))
          }).catch(() => {})
        }} />
    </View>
  )
}

const s = StyleSheet.create({
  container:   {flex:1,backgroundColor:'#F9FAFB'},
  center:      {flex:1,alignItems:'center',justifyContent:'center'},
  header:      {flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:12,paddingTop:52,paddingBottom:12,backgroundColor:'#fff',borderBottomWidth:1,borderBottomColor:'#E5E7EB'},
  hName:       {fontSize:16,fontWeight:'700',color:'#111827'},
  hPhone:      {fontSize:13,color:'#6B7280'},
  sBadge:      {paddingHorizontal:8,paddingVertical:4,borderRadius:20},
  sBadgeText:  {fontSize:11,fontWeight:'600',textTransform:'capitalize'},
  quickBar:    {flexDirection:'row',backgroundColor:'#fff',borderBottomWidth:1,borderBottomColor:'#E5E7EB'},
  qBtn:        {flex:1,alignItems:'center',paddingVertical:10,gap:2},
  qTxt:        {fontSize:10,fontWeight:'600'},
  tabBar:      {backgroundColor:'#fff',borderBottomWidth:1,borderBottomColor:'#E5E7EB',paddingHorizontal:8,paddingVertical:4,maxHeight:44},
  tab:         {paddingHorizontal:14,paddingVertical:6,borderRadius:20,marginRight:4,height:32,alignItems:'center',justifyContent:'center'},
  tabActive:   {backgroundColor:'#4F46E5'},
  tabTxt:      {fontSize:13,color:'#6B7280',fontWeight:'500'},
  tabTxtActive:{color:'#fff',fontWeight:'700'},
  infoCard:    {backgroundColor:'#fff',borderRadius:12,padding:12},
  infoLbl:     {fontSize:11,color:'#9CA3AF'},
  infoVal:     {fontSize:14,fontWeight:'600',color:'#111827',marginTop:1},
  section:     {backgroundColor:'#fff',borderRadius:12,padding:14},
  secTitle:    {fontSize:13,fontWeight:'700',color:'#374151',marginBottom:4},
  secHint:     {fontSize:12,color:'#9CA3AF',marginBottom:8},
  stChip:      {paddingHorizontal:12,paddingVertical:0,borderRadius:20,marginRight:6,height:30,alignItems:'center',justifyContent:'center'},
  stChipText:  {fontSize:12,fontWeight:'600',textTransform:'capitalize'},
  prodDisplay: {backgroundColor:'#EEF2FF',borderRadius:14,padding:14,borderWidth:1,borderColor:'#C7D2FE'},
  prodLabel:   {fontSize:10,color:'#6366F1',fontWeight:'700',textTransform:'uppercase',marginBottom:4},
  prodName:    {fontSize:17,fontWeight:'800',color:'#312E81'},
  prodDetail:  {fontSize:13,color:'#4338CA',marginTop:3},
  dropdownWrap:{borderWidth:1,borderColor:'#E5E7EB',borderRadius:12,overflow:'hidden'},
  dropdownItem:{flexDirection:'row',alignItems:'center',gap:10,padding:14,borderBottomWidth:1,borderBottomColor:'#F3F4F6',backgroundColor:'#fff'},
  dropdownItemActive:{backgroundColor:'#EEF2FF'},
  dropdownText:{fontSize:14,color:'#374151',fontWeight:'500',flex:1},
  dropdownTextActive:{color:'#4F46E5',fontWeight:'700'},
  dropdownSub: {fontSize:11,color:'#9CA3AF',marginTop:1},
  agentDot:    {width:32,height:32,borderRadius:16,alignItems:'center',justifyContent:'center'},
  input:       {backgroundColor:'#F9FAFB',borderWidth:1,borderColor:'#E5E7EB',borderRadius:10,padding:12,fontSize:14,color:'#111827'},
  saveBtn:     {backgroundColor:'#4F46E5',padding:12,borderRadius:10,alignItems:'center'},
  saveBtnText: {fontSize:14,color:'#fff',fontWeight:'700'},
  dateBtn:     {flexDirection:'row',alignItems:'center',gap:8,padding:10,backgroundColor:'#EEF2FF',borderRadius:10,borderWidth:1,borderColor:'#C7D2FE'},
  commBtns:    {flexDirection:'row',gap:8},
  cBtn:        {flex:1,alignItems:'center',padding:10,borderRadius:14,borderWidth:1.5,gap:3},
  cBtnTxt:     {fontSize:12,fontWeight:'700'},
  cBtnSub:     {fontSize:9,color:'#9CA3AF',textAlign:'center'},
  tChip:       {flex:1,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:4,padding:8,borderRadius:8,backgroundColor:'#F3F4F6'},
  logItem:     {backgroundColor:'#fff',borderRadius:10,padding:12,marginBottom:8,borderLeftWidth:4},
})
