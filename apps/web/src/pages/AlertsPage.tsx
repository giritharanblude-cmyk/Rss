import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import {
  TOPIC_CATEGORIES,
  alertRuleInputSchema,
  keywordCategoryInputSchema,
  topicSetInputSchema,
  type AlertRule,
  type AlertRuleInput,
  type KeywordCategory,
  type KeywordCategoryInput,
  type TopicCategory,
  type TopicSet,
  type TopicSetInput,
} from '@healthcare/shared';
import { api, ApiError, type AlertPreview } from '../api/client';
import {
  createKeywordCategory,
  deleteKeywordCategory,
  listKeywordCategories,
  updateKeywordCategory,
} from '../api/keyword-categories';
import { createTopicSet, deleteTopicSet, listTopicSets, updateTopicSet } from '../api/topic-sets';
import { AppHeader } from '../components/AppHeader';
import { LoadingState } from '../components/LoadingState';
import { Toast } from '../components/Toast';
import { PageControls } from '../components/PageControls';

const pageSize = 25;

const defaultRule: AlertRuleInput = {
  kind: 'digest',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  timeLocal: '08:00',
  timezone: 'Asia/Kolkata',
  topics: [],
  channels: ['email'],
  active: true,
};
const blankTopicSet: TopicSetInput = { name: '', categoryKeys: [], keywordCategoryIds: [] };
const blankKeywordCategory: KeywordCategoryInput = { name: '', keywords: [] };
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export function AlertsPage() {
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, retry: false });
  const rules = useQuery({
    queryKey: ['alert-rules', me.data?.user.id, page],
    queryFn: () => api.alertRules({ page, pageSize }),
    retry: false,
    enabled: Boolean(me.data),
  });
  const topicSets = useQuery({
    queryKey: ['topic-sets', me.data?.user.id],
    queryFn: listTopicSets,
    retry: false,
    enabled: Boolean(me.data),
  });
  const keywordCategories = useQuery({
    queryKey: ['keyword-categories', me.data?.user.id],
    queryFn: listKeywordCategories,
    retry: false,
    enabled: Boolean(me.data),
  });
  const [values, setValues] = useState<AlertRuleInput>(defaultRule);
  const [editing, setEditing] = useState<string | null>(null);
  const [topicSetFormOpen, setTopicSetFormOpen] = useState(false);
  const [editingTopicSetId, setEditingTopicSetId] = useState<string | null>(null);
  const [topicSetValues, setTopicSetValues] = useState<TopicSetInput>(blankTopicSet);
  const [topicSetError, setTopicSetError] = useState<string | null>(null);
  const [keywordCategoryFormOpen, setKeywordCategoryFormOpen] = useState(false);
  const [editingKeywordCategoryId, setEditingKeywordCategoryId] = useState<string | null>(null);
  const [keywordCategoryValues, setKeywordCategoryValues] =
    useState<KeywordCategoryInput>(blankKeywordCategory);
  const [keywordCategoryWords, setKeywordCategoryWords] = useState('');
  const [keywordCategoryError, setKeywordCategoryError] = useState<string | null>(null);
  const [limit, setLimit] = useState(10);
  const [preview, setPreview] = useState<AlertPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['alert-rules'] });
  const refreshTopicSets = () =>
    client.invalidateQueries({ queryKey: ['topic-sets', me.data?.user.id] });
  const refreshKeywordCategories = () =>
    client.invalidateQueries({ queryKey: ['keyword-categories', me.data?.user.id] });
  const saveTopicSet = useMutation({
    mutationFn: ({ id, input }: { id: string | null; input: TopicSetInput }) =>
      id ? updateTopicSet(id, input) : createTopicSet(input),
    onSuccess: refreshTopicSets,
  });
  const removeTopicSet = useMutation({
    mutationFn: deleteTopicSet,
    onSuccess: refreshTopicSets,
  });
  const saveKeywordCategory = useMutation({
    mutationFn: ({ id, input }: { id: string | null; input: KeywordCategoryInput }) =>
      id ? updateKeywordCategory(id, input) : createKeywordCategory(input),
    onSuccess: refreshKeywordCategories,
  });
  const removeKeywordCategory = useMutation({
    mutationFn: deleteKeywordCategory,
    onSuccess: refreshKeywordCategories,
  });
  const save = useMutation({
    mutationFn: () =>
      editing ? api.updateAlertRule(editing, values) : api.createAlertRule(values),
    onSuccess: async () => {
      await refresh();
      setEditing(null);
      setValues(defaultRule);
      setPreview(null);
      setNotice('Alert rule saved.');
    },
  });
  const remove = useMutation({
    mutationFn: api.deleteAlertRule,
    onSuccess: async () => {
      await refresh();
      setNotice('Alert rule deleted.');
    },
  });
  const toggle = useMutation({
    mutationFn: (rule: AlertRule) => {
      const { id: _id, createdAt: _createdAt, ...input } = rule;
      return api.updateAlertRule(rule.id, { ...input, active: !rule.active });
    },
    onSuccess: async () => {
      await refresh();
      setNotice('Alert rule updated.');
    },
  });
  const previewMutation = useMutation({
    mutationFn: () =>
      api.alertPreview({
        kind: values.kind,
        rule: values,
        limit,
      }),
    onSuccess: (value) => {
      setPreview(value);
      setError(null);
    },
    onError: (caught) => setError(messageOf(caught)),
  });

  if (me.isLoading || rules.isLoading)
    return (
      <main className="app-main">
        <LoadingState label="Loading alert rules…" />
      </main>
    );
  if (me.isError || !me.data) return <Navigate to="/login" replace />;
  if (rules.isError || !rules.data)
    return (
      <main className="app-main">
        <p role="alert">Alert rules could not be loaded.</p>
      </main>
    );
  function updateList<K extends keyof AlertRuleInput>(key: K, value: AlertRuleInput[K]) {
    setValues({ ...values, [key]: value });
  }

  function toggleDay(day: number) {
    updateList(
      'daysOfWeek',
      values.daysOfWeek.includes(day)
        ? values.daysOfWeek.filter((value) => value !== day)
        : [...values.daysOfWeek, day].sort(),
    );
  }

  function toggleTopic(topic: AlertRuleInput['topics'][number]) {
    setValues({
      ...values,
      topics: values.topics.includes(topic)
        ? values.topics.filter((value) => value !== topic)
        : [...values.topics, topic],
      topicSetId: null,
    });
  }

  function applyTopicSet(topicSet: TopicSet) {
    setValues({
      ...values,
      topics: [...topicSet.categoryKeys],
      keywordCategoryIds: [...topicSet.keywordCategoryIds],
      topicSetId: topicSet.id,
    });
    setError(null);
  }

  function editTopicSet(topicSet: TopicSet) {
    setEditingTopicSetId(topicSet.id);
    setTopicSetValues({
      name: topicSet.name,
      categoryKeys: [...topicSet.categoryKeys],
      keywordCategoryIds: [...topicSet.keywordCategoryIds],
    });
    setTopicSetFormOpen(true);
    setTopicSetError(null);
  }

  function toggleTopicSetCategory(category: TopicCategory) {
    setTopicSetValues((current) => ({
      ...current,
      categoryKeys: current.categoryKeys.includes(category)
        ? current.categoryKeys.filter((value) => value !== category)
        : [...current.categoryKeys, category],
    }));
  }

  function toggleTopicSetKeywordCategory(id: string) {
    setTopicSetValues((current) => {
      const selected = current.keywordCategoryIds ?? [];
      return {
        ...current,
        keywordCategoryIds: selected.includes(id)
          ? selected.filter((value) => value !== id)
          : [...selected, id],
      };
    });
  }

  async function submitTopicSet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = topicSetInputSchema.safeParse(topicSetValues);
    if (!parsed.success) {
      setTopicSetError(parsed.error.issues[0]?.message ?? 'Check the custom topic details.');
      return;
    }
    setTopicSetError(null);
    try {
      await saveTopicSet.mutateAsync({ id: editingTopicSetId, input: parsed.data });
      setTopicSetValues(blankTopicSet);
      setEditingTopicSetId(null);
      setTopicSetFormOpen(false);
      setNotice(editingTopicSetId ? 'Custom topic updated.' : 'Custom topic created.');
    } catch (caught) {
      setTopicSetError(messageOf(caught));
    }
  }

  function cancelTopicSetForm() {
    setTopicSetFormOpen(false);
    setEditingTopicSetId(null);
    setTopicSetValues(blankTopicSet);
    setTopicSetError(null);
  }

  async function removeTopicSetById(topicSet: TopicSet) {
    if (!window.confirm(`Delete the "${topicSet.name}" custom topic?`)) return;
    setTopicSetError(null);
    try {
      await removeTopicSet.mutateAsync(topicSet.id);
      setNotice('Custom topic deleted.');
    } catch (caught) {
      setTopicSetError(messageOf(caught));
    }
  }

  function toggleKeywordCategory(id: string) {
    const selected = values.keywordCategoryIds ?? [];
    setValues({
      ...values,
      keywordCategoryIds: selected.includes(id)
        ? selected.filter((value) => value !== id)
        : [...selected, id],
      topicSetId: null,
    });
  }

  function editKeywordCategory(category: KeywordCategory) {
    setEditingKeywordCategoryId(category.id);
    setKeywordCategoryValues({ name: category.name, keywords: [...category.keywords] });
    setKeywordCategoryWords(category.keywords.join('\n'));
    setKeywordCategoryError(null);
    setKeywordCategoryFormOpen(true);
  }

  async function submitKeywordCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = keywordCategoryInputSchema.safeParse({
      ...keywordCategoryValues,
      keywords: keywordCategoryWords
        .split(/\r?\n/)
        .map((keyword) => keyword.trim())
        .filter(Boolean),
    });
    if (!parsed.success) {
      setKeywordCategoryError(
        parsed.error.issues[0]?.message ?? 'Check the category name and keywords.',
      );
      return;
    }
    setKeywordCategoryError(null);
    try {
      await saveKeywordCategory.mutateAsync({
        id: editingKeywordCategoryId,
        input: parsed.data,
      });
      setKeywordCategoryFormOpen(false);
      setEditingKeywordCategoryId(null);
      setKeywordCategoryValues(blankKeywordCategory);
      setKeywordCategoryWords('');
      setNotice(editingKeywordCategoryId ? 'Keyword category updated.' : 'Keyword category added.');
    } catch (caught) {
      setKeywordCategoryError(messageOf(caught));
    }
  }

  function cancelKeywordCategoryForm() {
    setKeywordCategoryFormOpen(false);
    setEditingKeywordCategoryId(null);
    setKeywordCategoryValues(blankKeywordCategory);
    setKeywordCategoryWords('');
    setKeywordCategoryError(null);
  }

  async function deleteKeywordCategoryById(category: KeywordCategory) {
    if (!window.confirm(`Delete "${category.name}"?`)) return;
    setKeywordCategoryError(null);
    try {
      await removeKeywordCategory.mutateAsync(category.id);
      updateList(
        'keywordCategoryIds',
        (values.keywordCategoryIds ?? []).filter((id) => id !== category.id),
      );
      setNotice('Keyword category deleted.');
    } catch (caught) {
      setKeywordCategoryError(messageOf(caught));
    }
  }

  function toggleChannel(channel: 'email' | 'whatsapp') {
    updateList(
      'channels',
      values.channels.includes(channel)
        ? values.channels.filter((value) => value !== channel)
        : [...values.channels, channel],
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    const result = alertRuleInputSchema.safeParse(values);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Check the schedule settings.');
      return;
    }
    try {
      await save.mutateAsync();
      setError(null);
    } catch (caught) {
      setError(messageOf(caught));
    }
  }

  async function deleteRule(rule: AlertRule) {
    if (!window.confirm(`Delete this ${rule.kind} rule?`)) return;
    setNotice(null);
    try {
      await remove.mutateAsync(rule.id);
      setError(null);
    } catch (caught) {
      setError(messageOf(caught));
    }
  }

  async function toggleRule(rule: AlertRule) {
    setNotice(null);
    try {
      await toggle.mutateAsync(rule);
      setError(null);
    } catch (caught) {
      setError(messageOf(caught));
    }
  }

  function editRule(rule: AlertRule) {
    const { id, createdAt: _createdAt, ...input } = rule;
    setEditing(id);
    setValues(input);
    setPreview(null);
  }

  return (
    <div className="app-frame">
      <AppHeader user={me.data.user} />
      <main className="app-main sources-main" id="main-content" tabIndex={-1}>
        <div className="section-heading">
          <div>
            <h1>Alerts &amp; Schedule</h1>
            <p className="auth-subtitle">
              Configure digest schedules and optional instant alerts for important news.
            </p>
          </div>
        </div>
        <Toast message={notice} onDismiss={() => setNotice(null)} />
        <section className="settings-section" aria-labelledby="topics-heading">
          <div className="section-heading">
            <div>
              <h2 id="topics-heading">Topics</h2>
              <p className="form-hint">
                Custom topics are labels for fixed categories; keywords are not matched. Empty
                category lists mean all categories in a rule. Rules keep a snapshot of the
                categories you apply.
              </p>
            </div>
            {!topicSetFormOpen ? (
              <button
                type="button"
                onClick={() => {
                  setTopicSetValues(blankTopicSet);
                  setEditingTopicSetId(null);
                  setTopicSetError(null);
                  setTopicSetFormOpen(true);
                }}
              >
                Add custom topic
              </button>
            ) : null}
          </div>
          <section aria-labelledby="default-topics-heading">
            <h3 id="default-topics-heading">Default topics</h3>
            <ul>
              {TOPIC_CATEGORIES.map((category) => (
                <li key={category}>{category}</li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="custom-topics-heading">
            <h3 id="custom-topics-heading">Custom topics</h3>
            {topicSetError ? (
              <p className="banner banner-error" role="alert">
                {topicSetError}
              </p>
            ) : null}
            {topicSets.isLoading ? <LoadingState label="Loading custom topics…" /> : null}
            {topicSets.isError ? (
              <p className="banner banner-error" role="alert">
                Custom topics could not be loaded.
              </p>
            ) : null}
            {topicSetFormOpen ? (
              <form className="source-form" onSubmit={(event) => void submitTopicSet(event)}>
                <h4>{editingTopicSetId ? 'Edit custom topic' : 'New custom topic'}</h4>
                <label htmlFor="custom-topic-name">Custom topic name</label>
                <input
                  id="custom-topic-name"
                  value={topicSetValues.name}
                  maxLength={80}
                  onChange={(event) =>
                    setTopicSetValues({ ...topicSetValues, name: event.target.value })
                  }
                  required
                />
                <fieldset className="topic-options">
                  <legend>Fixed categories</legend>
                  {TOPIC_CATEGORIES.map((category) => (
                    <label className="check-option" key={category}>
                      <input
                        type="checkbox"
                        checked={topicSetValues.categoryKeys.includes(category)}
                        onChange={() => toggleTopicSetCategory(category)}
                      />
                      {category}
                    </label>
                  ))}
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() =>
                      setTopicSetValues((current) => ({ ...current, categoryKeys: [] }))
                    }
                  >
                    Clear topic categories
                  </button>
                </fieldset>
                <fieldset className="topic-options">
                  <legend>Keyword categories</legend>
                  {keywordCategories.data?.map((category) => (
                    <label className="check-option" key={category.id}>
                      <input
                        type="checkbox"
                        checked={(topicSetValues.keywordCategoryIds ?? []).includes(category.id)}
                        onChange={() => toggleTopicSetKeywordCategory(category.id)}
                      />
                      {category.name}
                    </label>
                  ))}
                  {keywordCategories.data?.length === 0 ? (
                    <p className="empty-state">No keyword categories saved yet.</p>
                  ) : null}
                </fieldset>
                <div className="source-form-actions">
                  <button type="submit" disabled={saveTopicSet.isPending}>
                    {saveTopicSet.isPending ? 'Saving…' : 'Save custom topic'}
                  </button>
                  <button type="button" className="button-secondary" onClick={cancelTopicSetForm}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : null}
            {topicSets.data?.length === 0 ? (
              <p className="empty-state">No custom topics saved yet.</p>
            ) : null}
            <div className="source-list">
              {topicSets.data?.map((topicSet) => (
                <article className="source-card" key={topicSet.id}>
                  <h4>{topicSet.name}</h4>
                  <p>
                    {topicSet.categoryKeys.join(', ') ||
                      (topicSet.keywordCategoryIds.length
                        ? 'No fixed categories'
                        : 'No categories yet')}
                    {topicSet.keywordCategoryIds.length
                      ? ` · Keyword categories: ${topicSet.keywordCategoryIds
                          .map(
                            (id) =>
                              keywordCategories.data?.find((category) => category.id === id)
                                ?.name ?? 'Unknown category',
                          )
                          .join(', ')}`
                      : ''}
                  </p>
                  <div className="source-actions">
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => applyTopicSet(topicSet)}
                    >
                      Apply to current rule
                    </button>
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => editTopicSet(topicSet)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="button-danger"
                      onClick={() => void removeTopicSetById(topicSet)}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </section>
        <section className="settings-section" aria-labelledby="keyword-categories-heading">
          <div className="section-heading">
            <div>
              <h2 id="keyword-categories-heading">Keyword categories</h2>
              <p className="form-hint">
                These match whole words or phrases in a news headline or summary at preview and
                alert time. They do not change the fixed classifier.
              </p>
            </div>
            {!keywordCategoryFormOpen ? (
              <button
                type="button"
                onClick={() => {
                  setKeywordCategoryValues(blankKeywordCategory);
                  setKeywordCategoryWords('');
                  setEditingKeywordCategoryId(null);
                  setKeywordCategoryError(null);
                  setKeywordCategoryFormOpen(true);
                }}
              >
                Add keyword category
              </button>
            ) : null}
          </div>
          {keywordCategoryError ? (
            <p className="banner banner-error" role="alert">
              {keywordCategoryError}
            </p>
          ) : null}
          {keywordCategories.isLoading ? (
            <LoadingState label="Loading keyword categories…" />
          ) : null}
          {keywordCategories.isError ? (
            <p className="banner banner-error" role="alert">
              Keyword categories could not be loaded.
            </p>
          ) : null}
          {keywordCategoryFormOpen ? (
            <form className="source-form" onSubmit={(event) => void submitKeywordCategory(event)}>
              <h3>{editingKeywordCategoryId ? 'Edit keyword category' : 'New keyword category'}</h3>
              <label htmlFor="keyword-category-name">Category name</label>
              <input
                id="keyword-category-name"
                value={keywordCategoryValues.name}
                maxLength={80}
                onChange={(event) =>
                  setKeywordCategoryValues({ ...keywordCategoryValues, name: event.target.value })
                }
                required
              />
              <label htmlFor="keyword-category-keywords">Keywords or phrases (one per line)</label>
              <textarea
                id="keyword-category-keywords"
                value={keywordCategoryWords}
                onChange={(event) => setKeywordCategoryWords(event.target.value)}
                rows={5}
                required
              />
              <p className="form-hint">
                Each keyword must be at least 3 characters. Matching is case-insensitive and uses
                whole words or phrases.
              </p>
              <div className="source-form-actions">
                <button type="submit" disabled={saveKeywordCategory.isPending}>
                  {saveKeywordCategory.isPending ? 'Saving…' : 'Save keyword category'}
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={cancelKeywordCategoryForm}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
          {keywordCategories.data?.length === 0 ? (
            <p className="empty-state">No keyword categories saved yet.</p>
          ) : null}
          <div className="source-list">
            {keywordCategories.data?.map((category) => (
              <article className="source-card" key={category.id}>
                <h3>{category.name}</h3>
                <p>Keywords: {category.keywords.join(', ')}</p>
                <div className="source-actions">
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => editKeywordCategory(category)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="button-danger"
                    onClick={() => void deleteKeywordCategoryById(category)}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
        {error ? (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        ) : null}
        <form className="source-form alert-form" onSubmit={(event) => void submit(event)}>
          <h2>{editing ? 'Edit alert rule' : 'New alert rule'}</h2>
          <p className="form-hint">Default digest: every day at 8:00 AM Asia/Kolkata.</p>
          <label htmlFor="alert-kind">Rule type</label>
          <select
            id="alert-kind"
            value={values.kind}
            onChange={(event) => updateList('kind', event.target.value as AlertRuleInput['kind'])}
          >
            <option value="digest">Digest</option>
            <option value="instant">Instant alert for important items</option>
          </select>
          {values.kind === 'digest' ? (
            <fieldset className="topic-options">
              <legend>Days of week</legend>
              <div className="check-grid">
                {weekdays.map((day, index) => (
                  <label className="check-option" key={day}>
                    <input
                      type="checkbox"
                      checked={values.daysOfWeek.includes(index)}
                      onChange={() => toggleDay(index)}
                    />
                    {day}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <label htmlFor="alert-time">Local time</label>
          <input
            id="alert-time"
            type="time"
            value={values.timeLocal}
            onChange={(event) => updateList('timeLocal', event.target.value)}
          />
          <label htmlFor="alert-timezone">Timezone</label>
          <input
            id="alert-timezone"
            value={values.timezone}
            onChange={(event) => updateList('timezone', event.target.value)}
            placeholder="Asia/Kolkata"
          />
          <fieldset className="topic-options">
            <legend>
              Fixed topics (none selected means all categories if no keyword category is selected)
            </legend>
            {TOPIC_CATEGORIES.map((topic) => (
              <label className="check-option" key={topic}>
                <input
                  type="checkbox"
                  checked={values.topics.includes(topic)}
                  onChange={() => toggleTopic(topic)}
                />
                {topic}
              </label>
            ))}
            <button
              type="button"
              className="button-secondary"
              onClick={() => setValues({ ...values, topics: [], topicSetId: null })}
            >
              Clear rule categories
            </button>
          </fieldset>
          <fieldset className="topic-options">
            <legend>Keyword categories</legend>
            <p className="form-hint">
              Selected categories add items whose headlines or summaries match their keywords. With
              no keyword categories selected, empty fixed topics keep the existing all-categories
              rule behavior.
            </p>
            {keywordCategories.data?.map((category) => (
              <label className="check-option" key={category.id}>
                <input
                  type="checkbox"
                  checked={(values.keywordCategoryIds ?? []).includes(category.id)}
                  onChange={() => toggleKeywordCategory(category.id)}
                />
                {category.name}
              </label>
            ))}
            {keywordCategories.data?.length === 0 ? (
              <p className="empty-state">Add a keyword category above to use it in a rule.</p>
            ) : null}
            <button
              type="button"
              className="button-secondary"
              onClick={() => setValues({ ...values, keywordCategoryIds: [], topicSetId: null })}
            >
              Clear keyword categories
            </button>
          </fieldset>
          <fieldset className="topic-options">
            <legend>Channels</legend>
            {(['email', 'whatsapp'] as const).map((channel) => (
              <label className="check-option" key={channel}>
                <input
                  type="checkbox"
                  checked={values.channels.includes(channel)}
                  onChange={() => toggleChannel(channel)}
                />
                {channel === 'email' ? 'Email' : 'WhatsApp'}
              </label>
            ))}
          </fieldset>
          <label className="check-option">
            <input
              type="checkbox"
              checked={values.active}
              onChange={(event) => updateList('active', event.target.checked)}
            />
            Rule enabled
          </label>
          <label htmlFor="alert-item-limit">Maximum items per recipient</label>
          <input
            id="alert-item-limit"
            type="number"
            min={1}
            max={50}
            value={limit}
            onChange={(event) =>
              setLimit(Math.min(50, Math.max(1, Number(event.target.value) || 1)))
            }
          />
          <div className="source-form-actions">
            <button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : editing ? 'Save changes' : 'Save rule'}
            </button>
            {editing ? (
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  setEditing(null);
                  setValues(defaultRule);
                }}
              >
                Cancel edit
              </button>
            ) : null}
            <button
              type="button"
              className="button-secondary"
              disabled={previewMutation.isPending}
              onClick={() => previewMutation.mutate()}
            >
              {previewMutation.isPending ? 'Building preview…' : 'Preview what would be sent now'}
            </button>
          </div>
        </form>

        <h2>Saved rules</h2>
        {rules.data.rules.length === 0 ? (
          <p className="empty-state">
            No saved rules yet. The form starts with the daily 8:00 AM IST digest default.
          </p>
        ) : null}
        <div className="source-list">
          {rules.data.rules.map((rule) => (
            <article className="source-card" key={rule.id}>
              <div className="source-card-header">
                <div>
                  <h3>
                    {rule.kind === 'digest' ? 'Digest' : 'Instant alert'} · {rule.timeLocal}{' '}
                    {rule.timezone}
                  </h3>
                  <p>
                    {rule.kind === 'digest'
                      ? rule.daysOfWeek.map((day) => weekdays[day]).join(', ') || 'No days selected'
                      : 'When an item is marked important'}
                  </p>
                </div>
                <span className={`source-state ${rule.active ? 'source-active' : ''}`}>
                  {rule.active ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <p>
                Topics:{' '}
                {rule.topics.join(', ') ||
                  (rule.keywordCategoryIds?.length
                    ? 'Keyword categories only'
                    : 'All categories')}{' '}
                · Channels: {rule.channels.join(', ')}
              </p>
              {rule.keywordCategoryIds?.length ? (
                <p>
                  Keyword categories:{' '}
                  {rule.keywordCategoryIds
                    .map(
                      (id) =>
                        keywordCategories.data?.find((category) => category.id === id)?.name ??
                        'Unknown category',
                    )
                    .join(', ')}
                </p>
              ) : null}
              <div className="source-actions">
                <button type="button" className="button-secondary" onClick={() => editRule(rule)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => void toggleRule(rule)}
                >
                  {rule.active ? 'Disable' : 'Enable'}
                </button>
                <button
                  type="button"
                  className="button-danger"
                  onClick={() => void deleteRule(rule)}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
        <PageControls
          page={page}
          pageSize={pageSize}
          total={rules.data.total}
          label="rules"
          onPageChange={setPage}
        />
        {preview ? <PreviewResult preview={preview} /> : null}
      </main>
    </div>
  );
}

function PreviewResult({ preview }: { preview: AlertPreview }) {
  return (
    <section className="preview-result" aria-label="Preview results">
      <h2>Preview · {preview.kind}</h2>
      <p>
        {preview.recipientCount} eligible recipients · {preview.itemCount} items · No messages sent
      </p>
      {preview.groups.length === 0 ? (
        <p className="empty-state">No eligible, consented recipients have matching items.</p>
      ) : null}
      {preview.groups.map((group) => (
        <article className="source-card" key={group.recipientId}>
          <h3>
            {group.recipientName} · {group.channels.join(', ')}
          </h3>
          {group.itemsByCategory.map((category) => (
            <section key={category.category}>
              <h4>{category.category}</h4>
              <ul>
                {category.items.map((item) => (
                  <li key={item.id}>
                    {item.headline} — {item.sourceName}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </article>
      ))}
    </section>
  );
}
