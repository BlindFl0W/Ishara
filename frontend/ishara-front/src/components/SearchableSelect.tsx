import { useState, useRef, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import '../styles/FormInput.css';

interface SelectOption {
  value: string;
  label: string;
}

interface SearchableSelectProps {
  label: string;
  id?: string;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  name?: string;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
}

export default function SearchableSelect({
  label,
  id,
  options,
  value,
  onChange,
  onBlur,
  error,
  placeholder,
  disabled
}: SearchableSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [dropdownPosition, setDropdownPosition] = useState<'down' | 'up'>('down');
  
  // Find the selected option's label to display in the input.
  const selectedOption = options.find(o => o.value === value);
  const [search, setSearch] = useState(selectedOption ? selectedOption.label : '');
  
  const containerRef = useRef<HTMLDivElement>(null);

  // Sync internal search state if value changes externally (e.g. resetForm)
  useEffect(() => {
    const opt = options.find(o => o.value === value);
    if (opt) {
      setSearch(opt.label);
    } else if (!value) {
      setSearch('');
    }
  }, [value, options]);

  // Calculate optimal dropdown position based on available screen space
  useEffect(() => {
    if (isOpen && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      
      // Our dropdown max-height is 200px, so if we have less than ~240px below 
      // and more space above, open it upwards.
      if (spaceBelow < 240 && spaceAbove > spaceBelow) {
        setDropdownPosition('up');
      } else {
        setDropdownPosition('down');
      }
    }
  }, [isOpen]);

  // Handle click outside to close dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        if (onBlur) onBlur();
        // Reset search to selected label if they didn't pick anything new
        const selectedOpt = options.find(o => o.value === value);
        setSearch(selectedOpt ? selectedOpt.label : '');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [value, options, onBlur]);

  const filteredOptions = options.filter(opt => 
    opt.label.toLowerCase().includes(search.toLowerCase())
  );

  const handleSelect = (opt: SelectOption) => {
    onChange(opt.value);
    setSearch(opt.label);
    setIsOpen(false);
  };

  return (
    <div className="form-group" ref={containerRef} style={{ position: 'relative' }}>
      <label htmlFor={id}>{label}</label>
      <div className="input-wrapper">
        <input
          id={id}
          type="text"
          className={error ? 'input-error' : ''}
          placeholder={placeholder || "Search or select..."}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => {
            setIsOpen(true);
            setSearch(''); // clear search to show all options
          }}
          autoComplete="off"
          disabled={disabled}
        />
        <span 
          className="chevron" 
          onClick={() => {
             if(!disabled) setIsOpen(!isOpen);
          }} 
          style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}
        >
          <ChevronDown size={16} />
        </span>
      </div>

      {isOpen && (
        <ul className={`searchable-dropdown ${dropdownPosition === 'up' ? 'dropdown-up' : ''}`}>
          {filteredOptions.length > 0 ? (
            filteredOptions.map(opt => (
              <li 
                key={opt.value} 
                onClick={() => handleSelect(opt)}
                className={opt.value === value ? 'selected' : ''}
              >
                {opt.label}
              </li>
            ))
          ) : (
            <li className="no-options">No options found</li>
          )}
        </ul>
      )}
      
      {error && <span className="error-msg">{error}</span>}
    </div>
  );
}
