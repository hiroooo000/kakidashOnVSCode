import { normalizeLineEndings, countNonWhitespace, isSemanticallyEqualJson } from './jsonUtils';

describe('jsonUtils', () => {
    test('normalizeLineEndings should convert CRLF to LF', () => {
        expect(normalizeLineEndings('a\r\nb\r\nc')).toBe('a\nb\nc');
        expect(normalizeLineEndings('a\nb')).toBe('a\nb');
    });

    test('countNonWhitespace should exclude spaces, tabs, LF, and CR', () => {
        expect(countNonWhitespace(' {\n\t"a": 1\r\n} ')).toBe(7);
        expect(countNonWhitespace('')).toBe(0);
    });

    describe('isSemanticallyEqualJson', () => {
        test('should treat identical and formatting-only differences as equal', () => {
            expect(isSemanticallyEqualJson('{"a":1}', '{"a":1}')).toBe(true);
            expect(isSemanticallyEqualJson('{\r\n  "a": 1\r\n}', '{\n  "a": 1\n}')).toBe(true);
            expect(isSemanticallyEqualJson('{\n  "a": 1,\n  "b": 2\n}', '{"a":1,"b":2}')).toBe(true);
        });

        test('should treat different JSON structures or values as not equal', () => {
            expect(isSemanticallyEqualJson('{"a":1}', '{"a":2}')).toBe(false);
            expect(isSemanticallyEqualJson('{"a":1}', '{"b":1}')).toBe(false);
        });

        test('should handle unicode escapes accurately', () => {
            expect(isSemanticallyEqualJson('{"a":"\\u0041"}', '{"a":"A"}')).toBe(true);
        });

        test('should return false for invalid JSON when text differs', () => {
            expect(isSemanticallyEqualJson('{bad', '{bad2')).toBe(false);
            expect(isSemanticallyEqualJson('{bad', '{bad')).toBe(true);
        });
    });
});
