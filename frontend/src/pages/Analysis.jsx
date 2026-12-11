import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api.js';
import { Bars, useChartTheme } from '../components/charts.jsx';
import { Card, Empty, Message, Page, TONES, Table, pct, title, useLoad, when } from '../components/ui.jsx';

const MODEL_NAMES = { random_forest: 'Random Forest', decision_tree: 'Decision Tree', fixed_threshold: 'Fixed thresholds' };

function Confusion({ matrix, labels }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-center text-xs">
        <thead>
          <tr>
            <th className="th">True ↓ / Predicted →</th>
            {labels.map((l) => <th key={l} className="px-1 py-1 font-medium text-slate-500">{title(l)}</th>)}
          </tr>
        </thead>
        <tbody>
          {matrix.map((row, i) => {
            const total = row.reduce((a, b) => a + b, 0) || 1;
            return (
              <tr key={labels[i]}>
                <th className="whitespace-nowrap px-2 text-left font-medium text-slate-500">{title(labels[i])}</th>
                {row.map((n, j) => (
                  <td key={labels[j]} className="p-2 tabular-nums" style={{ background: n ? `rgba(${i === j ? '16,185,129' : '244,63,94'},${0.15 + 0.6 * (n / total)})` : 'transparent' }}>{n}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Roc({ curves }) {
  const t = useChartTheme();
  const [selected, setSelected] = useState(3);
  const data = curves[selected].points.map(([fpr, tpr]) => ({ fpr, tpr }));
  return (
    <>
      <select className="input mb-2" aria-label="ROC class" value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
        {curves.map((c, i) => <option key={c.label} value={i}>{title(c.label)} (AUC {c.auc.toFixed(4)})</option>)}
      </select>
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={data} margin={{ top: 4, right: 8, left: -12, bottom: 16 }}>
          <CartesianGrid stroke={t.grid} />
          <XAxis type="number" dataKey="fpr" domain={[0, 1]} label={{ value: 'False positive rate', position: 'bottom', fontSize: 11, offset: 0 }} {...t.axis} />
          <YAxis type="number" domain={[0, 1]} {...t.axis} />
          <Tooltip {...t.tooltip} />
          <Line dataKey="tpr" name="True positive rate" stroke="#06b6d4" strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </>
  );
}

export default function Analysis() {
  const { data, error } = useLoad(() => api.get('/model/metrics'), []);
  const sessions = useLoad(() => api.get('/sessions?mode=hardware'), []);
  const [picked, setPicked] = useState(null);
  if (!data) return <Page heading="Machine Learning Analysis"><Message error={error} />{!error && <Empty>Loading…</Empty>}</Page>;

  const { metadata: meta, metrics: m } = data;
  const name = picked ?? m.selected_model;
  const model = m.models[name];
  const rows = [m.models.random_forest, m.models.decision_tree, m.threshold_baseline];
  const recorded = (sessions.data ?? []).filter((s) => s.windows > 0);
  const windows = recorded.reduce((a, s) => a + s.windows, 0);
  const correct = recorded.reduce((a, s) => a + s.correct, 0);
  const facts = [
    ['Source', meta.source],
    ['Version', meta.version],
    ['Trained', when(meta.trained_at)],
    ['Samples', `${meta.samples} (train ${meta.train}, validation ${meta.validation}, test ${meta.test}), split ${meta.split}`],
    ['Library', `scikit-learn ${meta.sklearn_version}`],
    ['Embedded copy (ESP32)', `${m.embedded.trees} trees, ${m.embedded.nodes} nodes, about ${(m.embedded.flash_bytes / 1024).toFixed(1)} kB of flash`],
  ];

  return (
    <Page heading="Machine Learning Analysis" sub={`Deployed model: ${MODEL_NAMES[m.selected_model]} v${meta.version} (selected on validation data)`}>
      <div className={`rounded-lg border px-3 py-2 text-sm ${TONES.warning.soft} ${TONES.warning.text}`}>
        <strong>Training and evaluation data: {m.data_type}.</strong> {m.notice}
      </div>
      <Card heading="Model source">
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {facts.map(([k, v]) => <div key={k}><dt className="text-slate-500">{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </Card>
      <Card heading="Comparison on the same test split">
        <Table rows={rows} columns={[
          { label: 'Method', render: (r) => <span className="font-medium">{MODEL_NAMES[r.name]}{r.name === m.selected_model && ' (deployed)'}</span> },
          { label: 'Accuracy', render: (r) => pct(r.accuracy, 2) },
          { label: 'Precision (macro)', render: (r) => pct(r.precision, 2) },
          { label: 'Recall (macro)', render: (r) => pct(r.recall, 2) },
          { label: 'F1 (macro)', render: (r) => pct(r.f1, 2) },
          { label: 'Cohen κ', render: (r) => r.cohen_kappa.toFixed(3) },
          { label: 'PC inference', render: (r) => (r.host_inference_ms ? `${r.host_inference_ms.toFixed(2)} ms` : '—') },
        ]} />
        <p className="mt-2 text-xs text-slate-500">Fixed thresholds: {m.threshold_baseline.note}</p>
      </Card>

      <div className="flex gap-2">
        {['random_forest', 'decision_tree'].map((k) => (
          <button key={k} className={`btn ${name === k ? 'btn-primary' : ''}`} onClick={() => setPicked(k)}>{MODEL_NAMES[k]}</button>
        ))}
      </div>
      <Card heading={`Confusion matrix: ${MODEL_NAMES[name]}`}><Confusion matrix={model.confusion_matrix} labels={meta.classes} /></Card>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card heading={`Per-class results: ${MODEL_NAMES[name]}`}>
          <Table rows={model.per_class} columns={[
            { label: 'Class', render: (r) => title(r.label) },
            { label: 'Precision', render: (r) => pct(r.precision) },
            { label: 'Recall', render: (r) => pct(r.recall) },
            { label: 'F1', render: (r) => pct(r.f1) },
            { label: 'Windows', render: (r) => r.support },
          ]} />
        </Card>
        <Card heading={`ROC curve (one vs rest): ${MODEL_NAMES[name]}`}><Roc curves={model.roc} /></Card>
        <Card heading={`Feature importance: ${MODEL_NAMES[m.selected_model]}`}>
          <Bars data={m.feature_importance} xKey="feature" horizontal height={440} bars={[{ key: 'impurity', name: 'Impurity importance', color: '#06b6d4' }]} />
        </Card>
        <Card heading="Detection latency (simulated signals, 3-window confirmation)">
          <Table rows={m.detection_latency} columns={[
            { label: 'Fault', render: (r) => title(r.label) },
            { label: 'Mean', render: (r) => (r.mean_ms ? `${Math.round(r.mean_ms)} ms` : '—') },
            { label: 'Worst', render: (r) => (r.max_ms ? `${Math.round(r.max_ms)} ms` : '—') },
            { label: 'Not detected', render: (r) => `${r.missed} of ${r.trials}` },
          ]} />
          <p className="mt-2 text-xs text-slate-500">Counted from fault onset in the 100 Hz signal. Excludes relay mechanical delay and network time.</p>
        </Card>
      </div>

      <Card heading="Hardware testing results" right={<button className="btn !py-1" onClick={sessions.reload}>Refresh</button>}>
        {windows ? (
          <>
            <p className="mb-2 text-sm">ESP32 verdicts matched the injected condition in <strong>{correct} of {windows}</strong> windows ({pct(correct / windows)}).</p>
            <Table rows={recorded} columns={[
              { label: 'Recorded', render: (s) => when(s.startedAt) },
              { label: 'Injected condition', render: (s) => title(s.condition) },
              { label: 'Windows', render: (s) => s.windows },
              { label: 'Correct', render: (s) => pct(s.correct / s.windows) },
            ]} />
          </>
        ) : <Empty>No hardware tests recorded. Connect the ESP32 and record a test on the Hardware Connection page.</Empty>}
      </Card>
    </Page>
  );
}
