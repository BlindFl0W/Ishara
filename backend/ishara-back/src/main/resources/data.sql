-- Insert Common Sign Languages
INSERT INTO languages (code, name, type) VALUES ('ASL', 'American Sign Language', 'SIGN') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('ArSL', 'Arabic Sign Language', 'SIGN') ON CONFLICT (code) DO NOTHING;

-- Insert Common Caption Languages
INSERT INTO languages (code, name, type) VALUES ('EN', 'English', 'CAPTION_SPOKEN') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('EGY', 'Egyptian Arabic', 'CAPTION_SPOKEN') ON CONFLICT (code) DO NOTHING;