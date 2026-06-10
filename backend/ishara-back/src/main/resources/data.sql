-- Insert Common Sign Languages
INSERT INTO languages (code, name, type) VALUES ('ASL', 'American Sign Language', 'SIGN') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('BSL', 'British Sign Language', 'SIGN') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('ArSL', 'Arabic Sign Language', 'SIGN') ON CONFLICT (code) DO NOTHING;

-- Insert Common Caption Languages
INSERT INTO languages (code, name, type) VALUES ('EN', 'English', 'CAPTION') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('AR', 'Arabic', 'CAPTION') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('FR', 'French', 'CAPTION') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('ES', 'Spanish', 'CAPTION') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('EGY', 'Egyptian Arabic', 'CAPTION') ON CONFLICT (code) DO NOTHING;