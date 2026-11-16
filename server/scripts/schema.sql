-- 校园网 2.0 全量 DDL（幂等：重建全部表）
DROP TABLE IF EXISTS replies, posts, exams, paths, quick_links, announcements,
                       categories, sessions, users, schools;

CREATE TABLE schools (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code         VARCHAR(20)  NOT NULL UNIQUE,
  name         VARCHAR(100) NOT NULL,
  email_domain VARCHAR(100) NULL,
  status       ENUM('enabled','disabled') NOT NULL DEFAULT 'enabled',
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE users (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id      INT UNSIGNED NULL,
  nickname       VARCHAR(50)  NOT NULL,
  email          VARCHAR(100) NOT NULL UNIQUE,
  password_hash  VARCHAR(100) NOT NULL,
  name           VARCHAR(50)  NOT NULL DEFAULT '',
  sid            VARCHAR(20)  NOT NULL DEFAULT '',
  college        VARCHAR(50)  NOT NULL DEFAULT '',
  degree         VARCHAR(20)  NULL,
  year           VARCHAR(10)  NULL,
  role           ENUM('student','admin','super') NOT NULL DEFAULT 'student',
  status         ENUM('pending','normal','muted','banned') NOT NULL DEFAULT 'pending',
  totp_secret    VARCHAR(255) NULL,
  totp_last_step BIGINT      NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (school_id) REFERENCES schools(id),
  KEY idx_school (school_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE sessions (
  sid        CHAR(64) PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  KEY idx_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE paths (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  name       VARCHAR(100) NOT NULL,
  route      TEXT NOT NULL,
  url        VARCHAR(500) NOT NULL DEFAULT '',
  category   VARCHAR(50)  NOT NULL,
  views      INT UNSIGNED NOT NULL DEFAULT 0,
  status     ENUM('online','offline') NOT NULL DEFAULT 'online',
  updated    DATE NOT NULL,
  FOREIGN KEY (school_id) REFERENCES schools(id),
  KEY idx_list (school_id, status, category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE exams (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id   INT UNSIGNED NOT NULL,
  title       VARCHAR(200) NOT NULL,
  course      VARCHAR(100) NOT NULL,
  category    VARCHAR(50)  NOT NULL,
  term        VARCHAR(50)  NOT NULL DEFAULT '',
  uploader_id INT UNSIGNED NOT NULL,
  uploader    VARCHAR(50)  NOT NULL,
  downloads   INT UNSIGNED NOT NULL DEFAULT 0,
  likes       INT UNSIGNED NOT NULL DEFAULT 0,
  status      ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  visible     TINYINT(1) NOT NULL DEFAULT 0,
  file_kind   ENUM('image','meta') NOT NULL,
  file_name   VARCHAR(255) NOT NULL,
  file_size   INT UNSIGNED NOT NULL DEFAULT 0,
  file_path   VARCHAR(255) NULL,
  date        DATE NOT NULL,
  FOREIGN KEY (school_id)   REFERENCES schools(id),
  FOREIGN KEY (uploader_id) REFERENCES users(id),
  KEY idx_list (school_id, status, visible, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE posts (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  board      VARCHAR(50)  NOT NULL,
  title      VARCHAR(200) NOT NULL,
  content    TEXT NOT NULL,
  meta       VARCHAR(100) NOT NULL DEFAULT '',
  author_id  INT UNSIGNED NOT NULL,
  author     VARCHAR(50)  NOT NULL,
  status     ENUM('pending','approved','banned') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (school_id)  REFERENCES schools(id),
  FOREIGN KEY (author_id) REFERENCES users(id),
  KEY idx_list (school_id, status, board, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE replies (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  post_id    INT UNSIGNED NOT NULL,
  author_id  INT UNSIGNED NOT NULL,
  author     VARCHAR(50) NOT NULL,
  content    TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (post_id)   REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id),
  KEY idx_post (post_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE announcements (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  content    VARCHAR(200) NOT NULL,
  order_num  INT NOT NULL DEFAULT 0,
  FOREIGN KEY (school_id) REFERENCES schools(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE quick_links (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  icon       VARCHAR(10)  NOT NULL DEFAULT '',
  name       VARCHAR(50)  NOT NULL,
  route      VARCHAR(200) NOT NULL,
  order_num  INT NOT NULL DEFAULT 0,
  enabled    TINYINT(1) NOT NULL DEFAULT 1,
  FOREIGN KEY (school_id) REFERENCES schools(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE categories (
  id        INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id INT UNSIGNED NOT NULL,
  name      VARCHAR(50) NOT NULL,
  FOREIGN KEY (school_id) REFERENCES schools(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
