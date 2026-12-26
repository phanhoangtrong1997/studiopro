import React, { useEffect, useState } from 'react';
import { formatMoneyInput, parseMoneyInput } from '../lib/utils';

interface MoneyInputProps {
  value: number;
  onChange: (num: number) => void;
  placeholder?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  name?: string;
  ariaLabel?: string;
}

/**
 * Ô nhập tiền tệ dùng text + inputMode="numeric":
 * - Cho phép xóa trắng hoàn toàn (không bị kẹt số 0).
 * - Tự động ngăn cách hàng nghìn bằng dấu cách (VD: 3 500 000).
 * - Lưu giá trị số nguyên thuần túy (VD: 3500000) lên state/Firestore.
 */
export const MoneyInput: React.FC<MoneyInputProps> = ({
  value,
  onChange,
  placeholder = '0',
  className = '',
  required = false,
  disabled = false,
  id,
  name,
  ariaLabel,
}) => {
  const [display, setDisplay] = useState<string>(() => formatMoneyInput(value));

  // Sync khi giá trị bên ngoài thay đổi (VD: chọn gói chụp, dán tin nhắn thông minh, điền nhanh cast)
  useEffect(() => {
    const currentNumeric = parseMoneyInput(display);
    if (value !== currentNumeric) {
      setDisplay(formatMoneyInput(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const digits = raw.replace(/[^\d]/g, '');
    if (!digits) {
      setDisplay('');
      onChange(0);
      return;
    }
    const cleaned = digits.replace(/^0+(?=\d)/, '');
    const formatted =
      cleaned === '0' ? '' : cleaned.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    setDisplay(formatted);
    onChange(Number(cleaned) || 0);
  };

  return (
    <input
      id={id}
      name={name}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      aria-label={ariaLabel}
      placeholder={placeholder}
      required={required}
      disabled={disabled}
      value={display}
      onChange={handleChange}
      className={className}
    />
  );
};
