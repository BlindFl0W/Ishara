-- Insert Common Sign Languages
INSERT INTO languages (code, name, type) VALUES ('ASL', 'American Sign Language', 'SIGN') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('BSL', 'British Sign Language', 'SIGN') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('ArSL', 'Arabic Sign Language', 'SIGN') ON CONFLICT (code) DO NOTHING;

-- Insert Common Spoken Languages
INSERT INTO languages (code, name, type) VALUES ('EN', 'English', 'SPOKEN') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('AR', 'Arabic', 'SPOKEN') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('FR', 'French', 'SPOKEN') ON CONFLICT (code) DO NOTHING;
INSERT INTO languages (code, name, type) VALUES ('ES', 'Spanish', 'SPOKEN') ON CONFLICT (code) DO NOTHING;
