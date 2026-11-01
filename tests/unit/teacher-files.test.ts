import {describe, it, expect} from 'vitest';
import {aiRequestSchema, fileCommandSchema, maxFileSize} from '@/domain/files';
const wid = '11111111-1111-4111-8111-111111111111';
const fid = '22222222-2222-4222-8222-222222222222';
describe('«ملفاتي» commands', () => {
  it('registers PDF, Word and images inside the school folder only', () => {
    const file = {
      action: 'register',
      workspaceId: wid,
      path: `${wid}/${fid}`,
      name: 'واجب.pdf',
      mime: 'application/pdf',
      size: 1000,
    };
    expect(fileCommandSchema.safeParse(file).success).toBe(true);
    expect(fileCommandSchema.safeParse({...file, mime: 'image/png'}).success).toBe(true);
    expect(fileCommandSchema.safeParse({...file, mime: 'application/x-msdownload'}).success).toBe(false);
    expect(fileCommandSchema.safeParse({...file, size: maxFileSize + 1}).success).toBe(false);
    expect(fileCommandSchema.safeParse({...file, path: `../${fid}`}).success).toBe(false);
    expect(fileCommandSchema.safeParse({...file, extra: 1}).success).toBe(false);
  });
  it('asks the AI only for known tasks, and a question needs text', () => {
    expect(aiRequestSchema.safeParse({workspaceId: wid, fileId: fid, kind: 'summary'}).success).toBe(true);
    expect(aiRequestSchema.safeParse({workspaceId: wid, fileId: fid, kind: 'solve', question: ''}).success).toBe(true);
    expect(aiRequestSchema.safeParse({workspaceId: wid, fileId: fid, kind: 'ask', question: 'ok'}).success).toBe(false);
    expect(
      aiRequestSchema.safeParse({workspaceId: wid, fileId: fid, kind: 'ask', question: 'ما الفكرة الرئيسية؟'}).success
    ).toBe(true);
    expect(aiRequestSchema.safeParse({workspaceId: wid, fileId: fid, kind: 'translate'}).success).toBe(false);
  });
});
