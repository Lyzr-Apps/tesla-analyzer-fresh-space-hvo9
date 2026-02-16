'use client'

import { useState, useEffect, useCallback } from 'react'
import { callAIAgent, AIAgentResponse } from '@/lib/aiAgent'
import { getSchedule, getScheduleLogs, pauseSchedule, resumeSchedule, cronToHuman, ExecutionLog, Schedule } from '@/lib/scheduler'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Separator } from '@/components/ui/separator'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { HiOutlineChartBar, HiOutlineCog6Tooth, HiOutlineClock, HiOutlineEnvelope, HiOutlineArrowPath, HiOutlineCheckCircle, HiOutlineXCircle, HiOutlineChevronDown, HiOutlineChevronUp, HiOutlineBolt, HiOutlineCalendarDays, HiOutlineTrash, HiOutlineArrowTrendingUp, HiOutlineArrowTrendingDown } from 'react-icons/hi2'
import { FiActivity, FiDollarSign, FiBarChart2, FiTrendingUp } from 'react-icons/fi'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MANAGER_AGENT_ID = '6992b2b8d0ddbd5a741fa5e9'
const SCHEDULE_ID = '6992b2c8399dfadeac377042'
const CRON_EXPRESSION = '30 8 * * *'
const STORAGE_KEY_HISTORY = 'tesla_analyses_history'
const STORAGE_KEY_SETTINGS = 'tesla_settings'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AnalysisData {
  analysis_date?: string
  current_price?: string
  pre_market_price?: string
  previous_close?: string
  daily_change_percent?: string
  volume?: string
  average_volume?: string
  support_levels?: string
  resistance_levels?: string
  volume_analysis?: string
  pre_market_outlook?: string
  key_news?: string
  analysis_summary?: string
  email_sent?: boolean
  email_recipient?: string
  email_status?: string
}

interface StoredAnalysis {
  id: string
  date: string
  data: AnalysisData
  summary: string
}

interface Settings {
  recipientEmail: string
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseAgentResponse(result: AIAgentResponse): AnalysisData | null {
  if (!result.success) return null

  const response = result.response
  const data = response?.result as Record<string, unknown> | string | undefined

  if (!data) return null

  if (typeof data === 'object' && !Array.isArray(data)) {
    if ((data as Record<string, unknown>).current_price) return data as unknown as AnalysisData

    const innerResult = (data as Record<string, unknown>).result
    if (innerResult && typeof innerResult === 'object') return innerResult as unknown as AnalysisData

    const innerResponse = (data as Record<string, unknown>).response
    if (innerResponse && typeof innerResponse === 'object') return innerResponse as unknown as AnalysisData

    return data as unknown as AnalysisData
  }

  if (typeof data === 'string') {
    try { return JSON.parse(data) as AnalysisData } catch { return null }
  }

  return null
}

function formatNumber(val: string | undefined): string {
  if (!val) return '--'
  const num = parseFloat(val.replace(/[^0-9.-]/g, ''))
  if (isNaN(num)) return val
  return num.toLocaleString('en-US')
}

function formatPrice(val: string | undefined): string {
  if (!val) return '--'
  const cleaned = val.replace(/[^0-9.-]/g, '')
  const num = parseFloat(cleaned)
  if (isNaN(num)) return val.startsWith('$') ? val : `$${val}`
  return `$${num.toFixed(2)}`
}

function getChangeColor(val: string | undefined): string {
  if (!val) return 'text-muted-foreground'
  const num = parseFloat(val.replace(/[^0-9.+-]/g, ''))
  if (isNaN(num)) {
    if (val.includes('+') || val.toLowerCase().includes('up')) return 'text-emerald-400'
    if (val.includes('-') || val.toLowerCase().includes('down')) return 'text-red-400'
    return 'text-muted-foreground'
  }
  if (num > 0) return 'text-emerald-400'
  if (num < 0) return 'text-red-400'
  return 'text-muted-foreground'
}

function isPositiveChange(val: string | undefined): boolean {
  if (!val) return false
  const num = parseFloat(val.replace(/[^0-9.+-]/g, ''))
  if (isNaN(num)) return val.includes('+') || val.toLowerCase().includes('up')
  return num >= 0
}

function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-2">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### '))
          return <h4 key={i} className="font-semibold text-sm mt-3 mb-1 text-foreground">{line.slice(4)}</h4>
        if (line.startsWith('## '))
          return <h3 key={i} className="font-semibold text-base mt-3 mb-1 text-foreground">{line.slice(3)}</h3>
        if (line.startsWith('# '))
          return <h2 key={i} className="font-bold text-lg mt-4 mb-2 text-foreground">{line.slice(2)}</h2>
        if (line.startsWith('- ') || line.startsWith('* '))
          return <li key={i} className="ml-4 list-disc text-sm text-foreground/80">{formatInline(line.slice(2))}</li>
        if (/^\d+\.\s/.test(line))
          return <li key={i} className="ml-4 list-decimal text-sm text-foreground/80">{formatInline(line.replace(/^\d+\.\s/, ''))}</li>
        if (!line.trim()) return <div key={i} className="h-1" />
        return <p key={i} className="text-sm text-foreground/80">{formatInline(line)}</p>
      })}
    </div>
  )
}

function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? <strong key={i} className="font-semibold text-foreground">{part}</strong> : part
  )
}

function formatDateStr(dateStr: string | undefined | null): string {
  if (!dateStr) return '--'
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return dateStr
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
  } catch {
    return dateStr
  }
}

// ---------------------------------------------------------------------------
// Sample data
// ---------------------------------------------------------------------------

const SAMPLE_DATA: AnalysisData = {
  analysis_date: '2026-02-16',
  current_price: '248.42',
  pre_market_price: '249.10',
  previous_close: '245.87',
  daily_change_percent: '+1.04%',
  volume: '72345120',
  average_volume: '65200000',
  support_levels: '$240.50, $235.00, $228.75',
  resistance_levels: '$252.00, $258.50, $265.00',
  volume_analysis: 'Volume is 10.9% above the 20-day average, suggesting increased institutional participation. The accumulation/distribution line has been trending upward over the past five sessions, indicating net buying pressure. Block trades accounted for approximately 18% of total volume, higher than the 30-day average of 14%.',
  pre_market_outlook: 'Pre-market activity shows TSLA trading at $249.10, up 1.31% from the previous close. Early indicators suggest positive momentum heading into the regular session. Options flow shows elevated call activity at the $250 and $255 strikes, indicating bullish positioning. The pre-market volume is approximately 2.3 million shares, which is above typical pre-market averages.',
  key_news: '- Tesla announces new Gigafactory expansion in Southeast Asia, expected to increase production capacity by 25%\n- Q4 delivery numbers exceeded analyst estimates by 8%, driven by strong Model Y demand in Europe\n- FSD v13.2 beta rollout begins next week with significant improvement in highway navigation\n- Analysts at Morgan Stanley maintain Overweight rating with $300 price target\n- Energy storage division reports record Megapack installations in Q4',
  analysis_summary: 'Tesla (TSLA) shows constructive price action with the stock trading above key short-term moving averages. The daily change of +1.04% reflects continued buying interest following strong delivery numbers. Volume patterns suggest accumulation phase with institutional participation increasing. Key support at $240.50 provides a solid floor, while resistance at $252 represents the next upside target. The pre-market strength and positive news catalysts support a cautiously bullish near-term outlook. Risk factors include broader market volatility and potential regulatory headwinds.',
  email_sent: true,
  email_recipient: 'analyst@example.com',
  email_status: 'Delivered successfully'
}

const SAMPLE_HISTORY: StoredAnalysis[] = [
  {
    id: 'sample-1',
    date: '2026-02-15T13:30:00Z',
    data: { ...SAMPLE_DATA, analysis_date: '2026-02-15', current_price: '245.87', daily_change_percent: '-0.52%', email_sent: true, email_status: 'Delivered successfully' },
    summary: 'TSLA at $245.87 (-0.52%). Volume below average. Consolidation pattern near support.'
  },
  {
    id: 'sample-2',
    date: '2026-02-14T13:30:00Z',
    data: { ...SAMPLE_DATA, analysis_date: '2026-02-14', current_price: '247.15', daily_change_percent: '+2.31%', email_sent: true, email_status: 'Delivered successfully' },
    summary: 'TSLA at $247.15 (+2.31%). Strong rally on delivery beat. High volume breakout.'
  },
  {
    id: 'sample-3',
    date: '2026-02-13T13:30:00Z',
    data: { ...SAMPLE_DATA, analysis_date: '2026-02-13', current_price: '241.57', daily_change_percent: '+0.18%', email_sent: false, email_status: 'Failed - recipient unreachable' },
    summary: 'TSLA at $241.57 (+0.18%). Quiet session, range-bound trading. Email delivery failed.'
  }
]

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function MetricCard({ label, value, icon, subtext, loading }: { label: string; value: string; icon: React.ReactNode; subtext?: React.ReactNode; loading?: boolean }) {
  if (loading) {
    return (
      <Card className="bg-card border-border">
        <CardContent className="p-5">
          <Skeleton className="h-4 w-24 mb-3" />
          <Skeleton className="h-8 w-32 mb-2" />
          <Skeleton className="h-3 w-20" />
        </CardContent>
      </Card>
    )
  }
  return (
    <Card className="bg-card border-border hover:border-accent/40 transition-all duration-300">
      <CardContent className="p-5">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-sans uppercase tracking-wider text-muted-foreground">{label}</span>
          <span className="text-accent">{icon}</span>
        </div>
        <div className="font-serif text-2xl font-bold text-foreground">{value}</div>
        {subtext && <div className="mt-1 text-xs font-sans">{subtext}</div>}
      </CardContent>
    </Card>
  )
}

function AnalysisSection({ title, content, icon }: { title: string; content: string | undefined; icon: React.ReactNode }) {
  if (!content) return null
  return (
    <div className="mb-5">
      <div className="flex items-center gap-2 mb-2">
        <span className="text-accent">{icon}</span>
        <h3 className="font-serif text-base font-semibold text-foreground">{title}</h3>
      </div>
      <div className="pl-6">{renderMarkdown(content)}</div>
    </div>
  )
}

function HistoryItem({ item, onDelete }: { item: StoredAnalysis; onDelete: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false)
  const emailSent = item.data?.email_sent

  return (
    <div className="border border-border rounded-lg mb-2 overflow-hidden">
      <button onClick={() => setExpanded(!expanded)} className="w-full flex items-center justify-between p-3 hover:bg-secondary/50 transition-colors text-left">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <span className="text-xs font-sans text-muted-foreground whitespace-nowrap">{formatDateStr(item.date)}</span>
          <Badge variant={emailSent ? 'default' : 'destructive'} className={emailSent ? 'bg-emerald-900/40 text-emerald-400 border-emerald-800/50 hover:bg-emerald-900/40' : ''}>
            {emailSent ? 'Sent' : 'Failed'}
          </Badge>
          <span className="text-xs font-sans text-foreground/70 truncate">{item.summary}</span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0 ml-2">
          <button onClick={(e) => { e.stopPropagation(); onDelete(item.id); }} className="text-muted-foreground hover:text-red-400 transition-colors p-1">
            <HiOutlineTrash className="w-3.5 h-3.5" />
          </button>
          {expanded ? <HiOutlineChevronUp className="w-4 h-4 text-muted-foreground" /> : <HiOutlineChevronDown className="w-4 h-4 text-muted-foreground" />}
        </div>
      </button>
      {expanded && (
        <div className="px-4 pb-4 border-t border-border">
          <div className="pt-3 space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <span className="text-xs text-muted-foreground font-sans">Price</span>
                <p className="text-sm font-semibold text-foreground">{formatPrice(item.data?.current_price)}</p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground font-sans">Change</span>
                <p className={`text-sm font-semibold ${getChangeColor(item.data?.daily_change_percent)}`}>{item.data?.daily_change_percent ?? '--'}</p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground font-sans">Volume</span>
                <p className="text-sm font-semibold text-foreground">{formatNumber(item.data?.volume)}</p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground font-sans">Email</span>
                <p className="text-sm font-semibold text-foreground">{item.data?.email_status ?? '--'}</p>
              </div>
            </div>
            {item.data?.analysis_summary && (
              <div className="mt-2">
                <span className="text-xs text-muted-foreground font-sans uppercase tracking-wider">Summary</span>
                <div className="mt-1">{renderMarkdown(item.data.analysis_summary)}</div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function ScheduleLogItem({ log }: { log: ExecutionLog }) {
  return (
    <div className="flex items-center gap-3 py-2 border-b border-border/50 last:border-b-0">
      {log.success ? <HiOutlineCheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" /> : <HiOutlineXCircle className="w-4 h-4 text-red-400 flex-shrink-0" />}
      <div className="flex-1 min-w-0">
        <span className="text-xs font-sans text-muted-foreground">{formatDateStr(log.executed_at)}</span>
        {log.error_message && <p className="text-xs text-red-400 truncate mt-0.5">{log.error_message}</p>}
      </div>
      <Badge variant="outline" className="text-xs flex-shrink-0">
        {log.attempt}/{log.max_attempts}
      </Badge>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Dashboard content
// ---------------------------------------------------------------------------

function DashboardContent({
  displayData,
  displayHistory,
  isAnalyzing,
  analysisError,
  analysisSuccess,
  schedule,
  scheduleLogs,
  scheduleLoading,
  isTogglingSchedule,
  humanCron,
  onRunAnalysis,
  onToggleSchedule,
  onDeleteHistory,
}: {
  displayData: AnalysisData | null
  displayHistory: StoredAnalysis[]
  isAnalyzing: boolean
  analysisError: string | null
  analysisSuccess: string | null
  schedule: Schedule | null
  scheduleLogs: ExecutionLog[]
  scheduleLoading: boolean
  isTogglingSchedule: boolean
  humanCron: string
  onRunAnalysis: () => void
  onToggleSchedule: () => void
  onDeleteHistory: (id: string) => void
}) {
  const positive = isPositiveChange(displayData?.daily_change_percent)

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Success banner */}
      {analysisSuccess && (
        <div className="flex items-center gap-3 p-3 rounded-lg bg-emerald-950/30 border border-emerald-800/40">
          <HiOutlineCheckCircle className="w-5 h-5 text-emerald-400 flex-shrink-0" />
          <span className="text-sm font-sans text-emerald-300">{analysisSuccess}</span>
        </div>
      )}

      {/* Error banner */}
      {analysisError && (
        <div className="flex items-center gap-3 p-3 rounded-lg bg-red-950/30 border border-red-800/40">
          <HiOutlineXCircle className="w-5 h-5 text-red-400 flex-shrink-0" />
          <span className="text-sm font-sans text-red-300">{analysisError}</span>
        </div>
      )}

      {/* Metric cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Last Close"
          value={displayData ? formatPrice(displayData.current_price) : '--'}
          icon={<FiDollarSign className="w-4 h-4" />}
          subtext={displayData?.previous_close ? <span className="text-muted-foreground">Prev: {formatPrice(displayData.previous_close)}</span> : undefined}
          loading={isAnalyzing}
        />
        <MetricCard
          label="Pre-Market"
          value={displayData ? formatPrice(displayData.pre_market_price) : '--'}
          icon={<FiActivity className="w-4 h-4" />}
          subtext={displayData?.pre_market_price ? <span className="text-muted-foreground">Pre-market quote</span> : undefined}
          loading={isAnalyzing}
        />
        <MetricCard
          label="Volume"
          value={displayData ? formatNumber(displayData.volume) : '--'}
          icon={<FiBarChart2 className="w-4 h-4" />}
          subtext={displayData?.average_volume ? <span className="text-muted-foreground">Avg: {formatNumber(displayData.average_volume)}</span> : undefined}
          loading={isAnalyzing}
        />
        <MetricCard
          label="Daily Change"
          value={displayData?.daily_change_percent ?? '--'}
          icon={positive ? <HiOutlineArrowTrendingUp className="w-4 h-4" /> : <HiOutlineArrowTrendingDown className="w-4 h-4" />}
          subtext={displayData?.daily_change_percent ? <span className={getChangeColor(displayData.daily_change_percent)}>{positive ? 'Positive' : 'Negative'} movement</span> : undefined}
          loading={isAnalyzing}
        />
      </div>

      {/* Action row */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
        <Button onClick={onRunAnalysis} disabled={isAnalyzing} className="bg-accent hover:bg-accent/80 text-accent-foreground font-sans px-6 h-11">
          {isAnalyzing ? (
            <>
              <HiOutlineArrowPath className="w-4 h-4 mr-2 animate-spin" />
              Analyzing...
            </>
          ) : (
            <>
              <HiOutlineBolt className="w-4 h-4 mr-2" />
              Run Analysis Now
            </>
          )}
        </Button>

        {/* Schedule status pill */}
        <div className="flex items-center gap-3 px-4 py-2 rounded-lg bg-secondary/50 border border-border">
          <HiOutlineClock className="w-4 h-4 text-accent" />
          <div className="text-xs font-sans">
            <span className="text-muted-foreground">Scheduled: </span>
            <span className="text-foreground">{humanCron} EST</span>
          </div>
          {schedule && (
            <Badge variant="outline" className={schedule.is_active ? 'bg-emerald-950/30 text-emerald-400 border-emerald-800/50' : 'bg-red-950/30 text-red-400 border-red-800/50'}>
              {schedule.is_active ? 'Active' : 'Paused'}
            </Badge>
          )}
          {!schedule && !scheduleLoading && (
            <Badge variant="outline" className="text-muted-foreground">Unknown</Badge>
          )}
        </div>
      </div>

      {/* Empty state */}
      {!displayData && !isAnalyzing && (
        <Card className="bg-card border-border">
          <CardContent className="p-8 text-center">
            <div className="w-16 h-16 rounded-full bg-accent/10 flex items-center justify-center mx-auto mb-4">
              <FiTrendingUp className="w-8 h-8 text-accent" />
            </div>
            <h3 className="font-serif text-xl font-bold text-foreground mb-2">Welcome to Tesla Stock Analysis</h3>
            <p className="text-sm font-sans text-muted-foreground max-w-md mx-auto mb-4">
              Click &quot;Run Analysis Now&quot; to fetch real-time TSLA market data, technical levels, volume analysis, and key news -- all delivered as a comprehensive report.
            </p>
            <p className="text-xs font-sans text-muted-foreground">
              Your analysis also runs automatically {humanCron} EST via the scheduler.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Latest Analysis Report */}
      {displayData && (
        <Card className="bg-card border-border">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="font-serif text-lg">Latest Analysis Report</CardTitle>
                <CardDescription className="font-sans text-xs mt-1">
                  {displayData.analysis_date ? `Analysis Date: ${displayData.analysis_date}` : 'Most recent analysis'}
                </CardDescription>
              </div>
              {displayData.email_sent !== undefined && (
                <Badge variant="outline" className={displayData.email_sent ? 'bg-emerald-950/30 text-emerald-400 border-emerald-800/50' : 'bg-red-950/30 text-red-400 border-red-800/50'}>
                  <HiOutlineEnvelope className="w-3 h-3 mr-1" />
                  {displayData.email_sent ? 'Email Sent' : 'Email Failed'}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            {/* Price Summary */}
            <div className="mb-5 p-4 rounded-lg bg-secondary/30 border border-border">
              <h3 className="font-serif text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
                <FiDollarSign className="w-4 h-4 text-accent" />
                Price Summary
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <span className="text-xs font-sans text-muted-foreground">Current</span>
                  <p className="text-lg font-serif font-bold text-foreground">{formatPrice(displayData.current_price)}</p>
                </div>
                <div>
                  <span className="text-xs font-sans text-muted-foreground">Pre-Market</span>
                  <p className="text-lg font-serif font-bold text-foreground">{formatPrice(displayData.pre_market_price)}</p>
                </div>
                <div>
                  <span className="text-xs font-sans text-muted-foreground">Previous Close</span>
                  <p className="text-lg font-serif font-bold text-foreground">{formatPrice(displayData.previous_close)}</p>
                </div>
                <div>
                  <span className="text-xs font-sans text-muted-foreground">Change</span>
                  <p className={`text-lg font-serif font-bold ${getChangeColor(displayData.daily_change_percent)}`}>{displayData.daily_change_percent ?? '--'}</p>
                </div>
              </div>
            </div>

            <Separator className="my-4" />

            {/* Volume Analysis */}
            <AnalysisSection title="Volume Analysis" content={displayData.volume_analysis} icon={<FiBarChart2 className="w-4 h-4" />} />

            {/* Key Levels */}
            {(displayData.support_levels || displayData.resistance_levels) && (
              <div className="mb-5">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-accent"><FiActivity className="w-4 h-4" /></span>
                  <h3 className="font-serif text-base font-semibold text-foreground">Key Levels</h3>
                </div>
                <div className="pl-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {displayData.support_levels && (
                    <div className="p-3 rounded-lg bg-emerald-950/20 border border-emerald-900/30">
                      <span className="text-xs font-sans uppercase tracking-wider text-emerald-400">Support</span>
                      <p className="text-sm font-sans text-foreground/80 mt-1">{displayData.support_levels}</p>
                    </div>
                  )}
                  {displayData.resistance_levels && (
                    <div className="p-3 rounded-lg bg-red-950/20 border border-red-900/30">
                      <span className="text-xs font-sans uppercase tracking-wider text-red-400">Resistance</span>
                      <p className="text-sm font-sans text-foreground/80 mt-1">{displayData.resistance_levels}</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Pre-Market Outlook */}
            <AnalysisSection title="Pre-Market Outlook" content={displayData.pre_market_outlook} icon={<HiOutlineArrowTrendingUp className="w-4 h-4" />} />

            {/* Key News */}
            <AnalysisSection title="Key News" content={displayData.key_news} icon={<HiOutlineCalendarDays className="w-4 h-4" />} />

            {/* Summary */}
            <AnalysisSection title="Analysis Summary" content={displayData.analysis_summary} icon={<HiOutlineChartBar className="w-4 h-4" />} />

            {/* Email status footer */}
            {(displayData.email_recipient || displayData.email_status) && (
              <>
                <Separator className="my-4" />
                <div className="flex items-center gap-4 text-xs font-sans text-muted-foreground">
                  <HiOutlineEnvelope className="w-4 h-4 flex-shrink-0" />
                  <span>Recipient: {displayData.email_recipient ?? '--'}</span>
                  <span className="hidden sm:inline">|</span>
                  <span>Status: {displayData.email_status ?? '--'}</span>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Two column: History + Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Analysis History */}
        <Card className="bg-card border-border">
          <CardHeader className="pb-3">
            <CardTitle className="font-serif text-base">Analysis History</CardTitle>
            <CardDescription className="font-sans text-xs">Past analyses stored locally</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            {displayHistory.length === 0 ? (
              <div className="text-center py-6">
                <p className="text-sm font-sans text-muted-foreground">No analyses yet. Run your first analysis above.</p>
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto pr-1">
                {displayHistory.map((item) => (
                  <HistoryItem key={item.id} item={item} onDelete={onDeleteHistory} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Schedule Management */}
        <Card className="bg-card border-border">
          <CardHeader className="pb-3">
            <CardTitle className="font-serif text-base">Schedule Management</CardTitle>
            <CardDescription className="font-sans text-xs">Automated daily analysis at 8:30 AM EST</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            {scheduleLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-8 w-3/4" />
                <Skeleton className="h-8 w-1/2" />
              </div>
            ) : (
              <div className="space-y-4">
                {/* Schedule info */}
                <div className="p-4 rounded-lg bg-secondary/30 border border-border">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <HiOutlineClock className="w-4 h-4 text-accent" />
                      <span className="text-sm font-sans font-medium text-foreground">{humanCron}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-sans text-muted-foreground">{schedule?.is_active ? 'Active' : 'Paused'}</span>
                      <Switch checked={schedule?.is_active ?? false} onCheckedChange={onToggleSchedule} disabled={isTogglingSchedule || !schedule} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs font-sans">
                    <div>
                      <span className="text-muted-foreground">Next Run</span>
                      <p className="text-foreground/80 mt-0.5">{schedule?.next_run_time ? formatDateStr(schedule.next_run_time) : '--'}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Last Run</span>
                      <p className="text-foreground/80 mt-0.5">{schedule?.last_run_at ? formatDateStr(schedule.last_run_at) : '--'}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Timezone</span>
                      <p className="text-foreground/80 mt-0.5">{schedule?.timezone ?? 'America/New_York'}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Last Status</span>
                      <p className="mt-0.5">
                        {schedule?.last_run_success === true && <span className="text-emerald-400">Success</span>}
                        {schedule?.last_run_success === false && <span className="text-red-400">Failed</span>}
                        {schedule?.last_run_success == null && <span className="text-muted-foreground">--</span>}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Execution logs */}
                <div>
                  <p className="text-xs font-sans uppercase tracking-wider text-muted-foreground mb-2">Recent Executions</p>
                  {scheduleLogs.length === 0 ? (
                    <p className="text-xs font-sans text-muted-foreground">No execution logs available.</p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto pr-1">
                      {scheduleLogs.map((log) => (
                        <ScheduleLogItem key={log.id} log={log} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Settings content
// ---------------------------------------------------------------------------

function SettingsContent({
  settings,
  settingsSaved,
  humanCron,
  onUpdateSettings,
  onSave,
}: {
  settings: Settings
  settingsSaved: boolean
  humanCron: string
  onUpdateSettings: (field: keyof Settings, value: string) => void
  onSave: () => void
}) {
  return (
    <div className="max-w-xl mx-auto space-y-6">
      <Card className="bg-card border-border">
        <CardHeader>
          <CardTitle className="font-serif text-lg">Email Delivery</CardTitle>
          <CardDescription className="font-sans text-xs">Configure where analysis reports are sent</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="text-xs font-sans uppercase tracking-wider text-muted-foreground mb-1.5 block">Recipient Email</label>
            <Input
              type="email"
              placeholder="analyst@example.com"
              value={settings.recipientEmail}
              onChange={(e) => onUpdateSettings('recipientEmail', e.target.value)}
              className="bg-secondary/30 border-border font-sans"
            />
            <p className="text-xs font-sans text-muted-foreground mt-1.5">Analysis reports will be emailed to this address.</p>
          </div>
          <Separator />
          <div>
            <label className="text-xs font-sans uppercase tracking-wider text-muted-foreground mb-1.5 block">Delivery Schedule</label>
            <div className="flex items-center gap-3 p-3 rounded-lg bg-secondary/30 border border-border">
              <HiOutlineClock className="w-4 h-4 text-accent" />
              <span className="text-sm font-sans text-foreground">{humanCron} EST (Daily)</span>
            </div>
            <p className="text-xs font-sans text-muted-foreground mt-1.5">The analysis pipeline runs automatically at this time.</p>
          </div>
          <Separator />
          <div className="flex items-center gap-3">
            <Button onClick={onSave} className="bg-accent hover:bg-accent/80 text-accent-foreground font-sans">
              Save Settings
            </Button>
            {settingsSaved && (
              <span className="flex items-center gap-1 text-sm font-sans text-emerald-400">
                <HiOutlineCheckCircle className="w-4 h-4" />
                Saved
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Agent info card */}
      <Card className="bg-card border-border">
        <CardHeader>
          <CardTitle className="font-serif text-lg">Agent Information</CardTitle>
          <CardDescription className="font-sans text-xs">Agents powering this application</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/30 border border-border">
              <div className="flex items-center gap-3">
                <div className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" />
                <div>
                  <p className="text-sm font-sans font-medium text-foreground">Tesla Analysis Coordinator</p>
                  <p className="text-xs font-sans text-muted-foreground">Manager agent -- orchestrates market research and email delivery</p>
                </div>
              </div>
              <Badge variant="outline" className="text-xs font-sans">JSON</Badge>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function Page() {
  // Navigation
  const [activeView, setActiveView] = useState<'dashboard' | 'settings'>('dashboard')

  // Sample data toggle
  const [showSample, setShowSample] = useState(false)

  // Analysis state
  const [analysisData, setAnalysisData] = useState<AnalysisData | null>(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const [analysisSuccess, setAnalysisSuccess] = useState<string | null>(null)
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)

  // History
  const [history, setHistory] = useState<StoredAnalysis[]>([])

  // Schedule
  const [schedule, setSchedule] = useState<Schedule | null>(null)
  const [scheduleLogs, setScheduleLogs] = useState<ExecutionLog[]>([])
  const [scheduleLoading, setScheduleLoading] = useState(false)
  const [isTogglingSchedule, setIsTogglingSchedule] = useState(false)

  // Settings
  const [settings, setSettings] = useState<Settings>({ recipientEmail: '' })
  const [settingsSaved, setSettingsSaved] = useState(false)

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const savedHistory = localStorage.getItem(STORAGE_KEY_HISTORY)
      if (savedHistory) {
        const parsed = JSON.parse(savedHistory)
        if (Array.isArray(parsed)) setHistory(parsed)
      }
    } catch { /* ignore */ }
    try {
      const savedSettings = localStorage.getItem(STORAGE_KEY_SETTINGS)
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings)
        if (parsed && typeof parsed === 'object') setSettings(parsed as Settings)
      }
    } catch { /* ignore */ }
  }, [])

  // Fetch schedule info on mount
  useEffect(() => {
    async function fetchScheduleInfo() {
      setScheduleLoading(true)
      try {
        const schedResult = await getSchedule(SCHEDULE_ID)
        if (schedResult.success && schedResult.schedule) {
          setSchedule(schedResult.schedule)
        }
        const logsResult = await getScheduleLogs(SCHEDULE_ID, { limit: 10 })
        if (logsResult.success && Array.isArray(logsResult.executions)) {
          setScheduleLogs(logsResult.executions)
        }
      } catch { /* ignore */ }
      setScheduleLoading(false)
    }
    fetchScheduleInfo()
  }, [])

  // Persist history helper
  const saveHistory = useCallback((newHistory: StoredAnalysis[]) => {
    setHistory(newHistory)
    try {
      localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(newHistory))
    } catch { /* ignore */ }
  }, [])

  // Run analysis
  const runAnalysis = useCallback(async () => {
    setIsAnalyzing(true)
    setAnalysisError(null)
    setAnalysisSuccess(null)
    setActiveAgentId(MANAGER_AGENT_ID)

    const recipientEmail = settings.recipientEmail || 'not specified'
    const message = `Run the complete Tesla (TSLA) daily stock analysis pipeline. Fetch real-time market data and send the analysis report to ${recipientEmail}.`

    try {
      const result = await callAIAgent(message, MANAGER_AGENT_ID)
      const data = parseAgentResponse(result)
      if (data) {
        setAnalysisData(data)
        const newEntry: StoredAnalysis = {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 9),
          date: new Date().toISOString(),
          data,
          summary: `TSLA at ${formatPrice(data.current_price)} (${data.daily_change_percent ?? 'N/A'}). ${(data.analysis_summary ?? '').slice(0, 80)}...`
        }
        saveHistory([newEntry, ...history].slice(0, 50))
        if (data.email_sent) {
          setAnalysisSuccess(`Analysis complete and sent to ${data.email_recipient ?? recipientEmail}`)
        } else {
          setAnalysisSuccess('Analysis complete')
        }
      } else {
        setAnalysisError('Could not parse the analysis response. Please try again.')
      }
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'An unexpected error occurred')
    }

    setIsAnalyzing(false)
    setActiveAgentId(null)
  }, [settings.recipientEmail, history, saveHistory])

  // Toggle schedule
  const handleToggleSchedule = useCallback(async () => {
    if (!schedule) return
    setIsTogglingSchedule(true)
    try {
      if (schedule.is_active) {
        await pauseSchedule(SCHEDULE_ID)
        setSchedule({ ...schedule, is_active: false })
      } else {
        await resumeSchedule(SCHEDULE_ID)
        setSchedule({ ...schedule, is_active: true })
      }
    } catch { /* ignore */ }
    setIsTogglingSchedule(false)
  }, [schedule])

  // Delete history item
  const deleteHistoryItem = useCallback((id: string) => {
    const updated = history.filter(h => h.id !== id)
    saveHistory(updated)
  }, [history, saveHistory])

  // Save settings
  const handleSaveSettings = useCallback(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings))
      setSettingsSaved(true)
      setTimeout(() => setSettingsSaved(false), 3000)
    } catch { /* ignore */ }
  }, [settings])

  // Display data -- either sample or real
  const displayData = showSample ? SAMPLE_DATA : analysisData
  const displayHistory = showSample ? SAMPLE_HISTORY : history

  const humanCron = cronToHuman(CRON_EXPRESSION)

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Sidebar */}
      <div className="w-16 md:w-56 flex-shrink-0 bg-card border-r border-border flex flex-col">
        {/* Logo area */}
        <div className="p-4 border-b border-border">
          <div className="hidden md:flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-accent/20 flex items-center justify-center">
              <FiTrendingUp className="w-4 h-4 text-accent" />
            </div>
            <div>
              <h1 className="font-serif text-sm font-bold text-foreground leading-tight">TSLA</h1>
              <p className="text-[10px] font-sans text-muted-foreground">Stock Analysis</p>
            </div>
          </div>
          <div className="md:hidden flex justify-center">
            <div className="w-8 h-8 rounded-lg bg-accent/20 flex items-center justify-center">
              <FiTrendingUp className="w-4 h-4 text-accent" />
            </div>
          </div>
        </div>

        {/* Nav items */}
        <nav className="flex-1 p-2 space-y-1">
          <button onClick={() => setActiveView('dashboard')} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 ${activeView === 'dashboard' ? 'bg-accent/15 text-accent' : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'}`}>
            <HiOutlineChartBar className="w-5 h-5 flex-shrink-0" />
            <span className="hidden md:inline text-sm font-sans font-medium">Dashboard</span>
          </button>
          <button onClick={() => setActiveView('settings')} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 ${activeView === 'settings' ? 'bg-accent/15 text-accent' : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'}`}>
            <HiOutlineCog6Tooth className="w-5 h-5 flex-shrink-0" />
            <span className="hidden md:inline text-sm font-sans font-medium">Settings</span>
          </button>
        </nav>

        {/* Agent info at bottom */}
        <div className="p-3 border-t border-border">
          <div className="hidden md:block">
            <p className="text-[10px] font-sans uppercase tracking-wider text-muted-foreground mb-2">Agent</p>
            <div className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${activeAgentId ? 'bg-amber-400 animate-pulse' : 'bg-emerald-500'}`} />
              <span className="text-xs font-sans text-foreground/70 truncate">Tesla Coordinator</span>
            </div>
          </div>
          <div className="md:hidden flex justify-center">
            <div className={`w-2 h-2 rounded-full ${activeAgentId ? 'bg-amber-400 animate-pulse' : 'bg-emerald-500'}`} />
          </div>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top bar */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-border bg-card/50">
          <div className="flex items-center gap-3">
            <h2 className="font-serif text-lg font-bold text-foreground">
              {activeView === 'dashboard' ? 'Tesla Stock Analysis' : 'Settings'}
            </h2>
            {activeView === 'dashboard' && (
              <Badge variant="outline" className="bg-accent/10 text-accent border-accent/30 font-sans text-xs">TSLA</Badge>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-sans text-muted-foreground hidden sm:inline">Sample Data</span>
            <Switch checked={showSample} onCheckedChange={setShowSample} />
          </div>
        </div>

        {/* Content area */}
        <ScrollArea className="flex-1">
          <div className="p-6">
            {activeView === 'dashboard' ? (
              <DashboardContent
                displayData={displayData}
                displayHistory={displayHistory}
                isAnalyzing={isAnalyzing}
                analysisError={analysisError}
                analysisSuccess={analysisSuccess}
                schedule={schedule}
                scheduleLogs={scheduleLogs}
                scheduleLoading={scheduleLoading}
                isTogglingSchedule={isTogglingSchedule}
                humanCron={humanCron}
                onRunAnalysis={runAnalysis}
                onToggleSchedule={handleToggleSchedule}
                onDeleteHistory={deleteHistoryItem}
              />
            ) : (
              <SettingsContent
                settings={settings}
                settingsSaved={settingsSaved}
                humanCron={humanCron}
                onUpdateSettings={(field, value) => setSettings(prev => ({ ...prev, [field]: value }))}
                onSave={handleSaveSettings}
              />
            )}
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}
