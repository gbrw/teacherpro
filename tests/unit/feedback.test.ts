import {describe, expect, it} from 'vitest';
import {
  adminFeedbackCommand,
  bugInput,
  diagnosticsSchema,
  feedbackCommand,
  pictureSchema,
  routeSchema,
  sniffPicture,
  type Proposal,
  type Page,
} from '@/domain/feedback';
import {createFeedbackDemo} from '@/demo/feedback-demo';

const idea = {
  title: 'تصدير الدرجات إلى Excel',
  description: 'وصف كافٍ يشرح الحاجة والفائدة للمدرسين.',
  category: 'grades',
};
const uuid = '11111111-1111-4111-8111-111111111111';

describe('feedback input', () => {
  it('recognises pictures by their bytes, not their names', () => {
    expect(sniffPicture(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffPicture(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffPicture(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe(
      'image/webp'
    );
    expect(sniffPicture(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
    expect(sniffPicture(new Uint8Array([0x4d, 0x5a]))).toBeNull();
  });
  it('keeps only the path of the current page', () => {
    expect(routeSchema.parse('/grades?workspace=abc&token=x#top')).toBe('/grades');
    expect(routeSchema.safeParse('javascript:alert(1)').success).toBe(false);
    expect(routeSchema.safeParse('/a/<script>').success).toBe(false);
  });
  it('drops every diagnostic that is not on the allowlist', () => {
    expect(
      diagnosticsSchema.parse({appVersion: '1.0', device: 'mobile', cookie: 'sid=1', token: 'x', html: '<b>'})
    ).toEqual({
      appVersion: '1.0',
      device: 'mobile',
    });
  });
  it('refuses fields the teacher may not set (owner, status, votes)', () => {
    expect(feedbackCommand.safeParse({action: 'request.create', ...idea}).success).toBe(true);
    expect(feedbackCommand.safeParse({action: 'request.create', ...idea, ownerId: uuid}).success).toBe(false);
    expect(feedbackCommand.safeParse({action: 'request.create', ...idea, moderationStatus: 'approved'}).success).toBe(
      false
    );
    expect(feedbackCommand.safeParse({action: 'request.vote', id: uuid, on: true, votes: 99}).success).toBe(false);
    expect(bugInput.safeParse({category: 'ui', description: 'وصف المشكلة كافٍ', status: 'closed'}).success).toBe(false);
    expect(bugInput.safeParse({category: 'ui', description: 'وصف المشكلة كافٍ', priority: 'critical'}).success).toBe(
      false
    );
  });
  it('accepts only pictures the upload route signed', () => {
    const pic = {path: `${uuid}/${uuid}`, mime: 'image/png', size: 100, token: 'a'.repeat(64)};
    expect(pictureSchema.safeParse(pic).success).toBe(true);
    expect(pictureSchema.safeParse({...pic, mime: 'image/svg+xml'}).success).toBe(false);
    expect(pictureSchema.safeParse({...pic, size: 4 * 1024 * 1024}).success).toBe(false);
    expect(pictureSchema.safeParse({...pic, path: `../${uuid}`}).success).toBe(false);
    expect(
      feedbackCommand.safeParse({action: 'request.create', ...idea, attachments: [pic, pic, pic, pic]}).success
    ).toBe(false);
  });
  it('requires a reason for rejecting or asking for changes, and a target for merging', () => {
    const base = {action: 'moderate', id: uuid, baseVersion: 1};
    expect(adminFeedbackCommand.safeParse({...base, step: 'reject'}).success).toBe(false);
    expect(adminFeedbackCommand.safeParse({...base, step: 'reject', note: 'خارج النطاق'}).success).toBe(true);
    expect(adminFeedbackCommand.safeParse({...base, step: 'merge'}).success).toBe(false);
    expect(adminFeedbackCommand.safeParse({...base, step: 'roadmap', status: 'shipped'}).success).toBe(true);
    expect(adminFeedbackCommand.safeParse({action: 'ticket', id: uuid, baseVersion: 1, status: 'new'}).success).toBe(
      false
    );
  });
});

describe('feedback demo follows the same rules', () => {
  it('keeps a new proposal out of the public list until it is approved, then counts one vote per teacher', async () => {
    const api = createFeedbackDemo();
    const {id} = await api.post<{id: string}>({action: 'request.create', ...idea, attachments: []});
    const pub = () => api.get<Page<Proposal>>('proposals', {scope: 'public'});
    expect((await pub()).items.some(p => p.id === id)).toBe(false);
    expect((await api.get<Page<Proposal>>('proposals', {scope: 'mine'})).items.some(p => p.id === id)).toBe(true);
    await expect(api.post({action: 'request.vote', id, on: true})).rejects.toThrow('NOT_FOUND');
    const mine = (await api.get<Page<Proposal>>('proposals', {scope: 'mine'})).items.find(p => p.id === id)!;
    await api.adminPost({action: 'moderate', id, baseVersion: mine.version, step: 'approve', note: ''});
    expect((await pub()).items.some(p => p.id === id)).toBe(true);
    await api.post({action: 'request.vote', id, on: true});
    const r = await api.post<{votes: number}>({action: 'request.vote', id, on: true});
    expect(r.votes).toBe(1);
  });
  it('hides internal notes and staff-only events from the reporter', async () => {
    const api = createFeedbackDemo();
    const {id} = await api.post<{id: string}>({
      action: 'report.create',
      category: 'ui',
      description: 'زر لا يعمل',
      attachments: [],
    });
    await api.adminPost({action: 'reply', id, body: 'ملاحظة داخلية', internal: true});
    await api.adminPost({action: 'reply', id, body: 'هل جربت التحديث؟', internal: false});
    const staff = await api.adminGet<{messages: unknown[]}>('ticket', {id});
    const reporter = await api.get<{messages: {body: string}[]; diagnostics?: unknown}>('ticket', {id});
    expect(staff.messages).toHaveLength(2);
    expect(reporter.messages.map(m => m.body)).toEqual(['هل جربت التحديث؟']);
    expect(reporter.diagnostics).toBeUndefined();
  });
});
