import { describe, expect, it } from 'vitest';
// eslint-disable-next-line no-restricted-imports
import {
  allVerified,
  buildVerificationRows,
  compareFullName,
  compareNationalId,
  createInitialChecked,
} from '../src/client/components/wizard/steps/pb4/pb4-verify';

describe('PB4 death-certificate 7-field verification', () => {
  const subject = {
    cifId: 'CIF-ESTATE-001',
    fullName: 'Võ Văn Thịnh',
    nationalId: '079******001',
  };

  it('compares Vietnamese names ignoring case, diacritics and extra spaces', () => {
    expect(compareFullName('VÕ VĂN THỊNH', 'Võ Văn Thịnh')).toBe(true);
    expect(compareFullName('vo  van  thinh', 'Võ Văn Thịnh')).toBe(true);
    expect(compareFullName('Nguyễn Văn A', 'Võ Văn Thịnh')).toBe(false);
    expect(compareFullName('', 'Võ Văn Thịnh')).toBeNull();
  });

  it('compares raw and masked national IDs cleanly', () => {
    expect(compareNationalId('079160009001', '079******001')).toBe(true);
    expect(compareNationalId('079******001', '079******001')).toBe(true);
    expect(compareNationalId('079160009999', '079******001')).toBe(false);
    expect(compareNationalId('079160009001', '079160009001')).toBe(true);
  });

  it('requires all 7 checkboxes and zero mismatches before confirming', () => {
    const rows = buildVerificationRows(
      {
        fullName: 'VÕ VĂN THỊNH',
        dateOfBirth: '1960-05-14',
        nationalId: '079******001',
        hometown: 'Phường Bến Thành, Quận 1, Thành phố Hồ Chí Minh',
        deathDate: '2026-11-18',
        placeOfDeath: 'Thành phố Hồ Chí Minh',
        subjectRef: 'CIF-ESTATE-001',
      },
      subject,
    );
    expect(rows).toHaveLength(7);
    const checked = createInitialChecked();
    expect(allVerified(checked, rows)).toBe(false);

    for (const r of rows) checked[r.key] = true;
    expect(allVerified(checked, rows)).toBe(true);

    const mismatchedRows = buildVerificationRows(
      {
        fullName: 'Võ Văn Khác',
        dateOfBirth: '1960-05-14',
        nationalId: '079******001',
        hometown: 'HCM',
        deathDate: '2026-11-18',
        placeOfDeath: 'HCM',
        subjectRef: 'CIF-ESTATE-001',
      },
      subject,
    );
    expect(allVerified(checked, mismatchedRows)).toBe(false);
  });
});
