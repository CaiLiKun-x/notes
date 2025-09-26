// 工具函数：HTML 转义
function escapeHtml(text) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, function (m) { return map[m]; });
}

// 工具函数：验证输入
function validateInput(input, maxLength = 1000) {
    if (!input || typeof input !== 'string') return '';
    return input.trim().substring(0, maxLength);
}

// 工具函数：生成简单的会话令牌
function generateSessionToken() {
    return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

// 工具函数：验证会话
async function validateSession(request, env) {
    const sessionToken = request.headers.get('Cookie')?.match(/session=([^;]+)/)?.[1];
    if (!sessionToken) return false;

    const validSession = await env.SESSIONS.get(sessionToken);
    return validSession === 'valid';
}

// 工具函数：设置会话
async function setSession(env) {
    const sessionToken = generateSessionToken();
    await env.SESSIONS.put(sessionToken, 'valid', { expirationTtl: 3600 }); // 1小时过期
    return sessionToken;
}

// 工具函数：清除会话
async function clearSession(request, env) {
    const sessionToken = request.headers.get('Cookie')?.match(/session=([^;]+)/)?.[1];
    if (sessionToken) {
        await env.SESSIONS.delete(sessionToken);
    }
}

// 工具函数：排序笔记
async function sortNotes(notes, sortBy, env) {
    if (sortBy === "title") {
        return notes.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === "created") {
        // 按创建时间排序
        const notesWithData = await Promise.all(notes.map(async (note) => {
            const noteDataStr = await env.NOTES.get(note.name) || "";
            let createdAt;
            try {
                const noteData = JSON.parse(noteDataStr);
                createdAt = noteData.createdAt;
            } catch (e) {
                createdAt = new Date().toISOString();
            }
            return { ...note, createdAt };
        }));
        return notesWithData.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } else {
        // 默认按更新时间排序
        const notesWithData = await Promise.all(notes.map(async (note) => {
            const noteDataStr = await env.NOTES.get(note.name) || "";
            let updatedAt;
            try {
                const noteData = JSON.parse(noteDataStr);
                updatedAt = noteData.updatedAt;
            } catch (e) {
                updatedAt = new Date().toISOString();
            }
            return { ...note, updatedAt };
        }));
        return notesWithData.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    }
}

// 工具函数：生成笔记HTML
async function generateNoteHtml(note, env) {
    const escapedName = escapeHtml(note.name);
    // 获取笔记数据
    const noteDataStr = await env.NOTES.get(note.name) || "";
    let noteData, content, createdAt, updatedAt;

    try {
        noteData = JSON.parse(noteDataStr);
        content = noteData.content || "";
        createdAt = noteData.createdAt;
        updatedAt = noteData.updatedAt;
    } catch (e) {
        // 兼容旧格式
        content = noteDataStr;
        createdAt = updatedAt = new Date().toISOString();
    }

    const preview = escapeHtml(content.substring(0, 100)) + (content.length > 100 ? "..." : "");
    const formatDate = (dateStr) => {
        const date = new Date(dateStr);
        return date.toLocaleDateString('zh-CN', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    return `
        <li>
          <div class="note-content">
            <a href="?title=${encodeURIComponent(note.name)}" class="note-link">${escapedName}</a>
            <div class="note-preview">${preview}</div>
            <div class="note-meta">
              <span class="note-date">创建: ${formatDate(createdAt)}</span>
              ${createdAt !== updatedAt ? `<span class="note-date">更新: ${formatDate(updatedAt)}</span>` : ''}
            </div>
          </div>
          <form method="POST" action="?delete=${encodeURIComponent(note.name)}" style="display: inline;" onsubmit="return confirm('确定要删除这个笔记吗？')">
            <button type="submit" class="delete-link" style="border: none; background: none; cursor: pointer;">删除</button>
          </form>
        </li>`;
}

// 工具函数：处理笔记列表页面
async function handleNotesListPage(request, env, url) {
    const allKeys = await env.NOTES.list();
    const searchQuery = url.searchParams.get("search") || "";
    const sortBy = url.searchParams.get("sort") || "updated";
    const page = parseInt(url.searchParams.get("page")) || 1;
    const pageSize = 10; // 每页显示10条

    // 过滤笔记
    let filteredNotes = allKeys.keys;
    if (searchQuery) {
        filteredNotes = allKeys.keys.filter(note =>
            note.name.toLowerCase().includes(searchQuery.toLowerCase())
        );
    }

    // 排序笔记
    filteredNotes = await sortNotes(filteredNotes, sortBy, env);

    // 计算分页
    const totalNotes = filteredNotes.length;
    const totalPages = Math.ceil(totalNotes / pageSize);
    const startIndex = (page - 1) * pageSize;
    const endIndex = startIndex + pageSize;
    const paginatedNotes = filteredNotes.slice(startIndex, endIndex);

    // 生成笔记HTML
    let notesListHtml = "";
    for (const note of paginatedNotes) {
        notesListHtml += await generateNoteHtml(note, env);
    }

    // 生成分页HTML
    let paginationHtml = "";
    if (totalPages > 1) {
        paginationHtml = '<div class="pagination">';

        // 上一页
        if (page > 1) {
            const prevUrl = new URL(url);
            prevUrl.searchParams.set('page', page - 1);
            paginationHtml += `<a href="${prevUrl.pathname + prevUrl.search}" class="page-btn prev-btn">« 上一页</a>`;
        }

        // 页码
        const startPage = Math.max(1, page - 2);
        const endPage = Math.min(totalPages, page + 2);

        for (let i = startPage; i <= endPage; i++) {
            const pageUrl = new URL(url);
            pageUrl.searchParams.set('page', i);
            const activeClass = i === page ? 'active' : '';
            paginationHtml += `<a href="${pageUrl.pathname + pageUrl.search}" class="page-btn ${activeClass}">${i}</a>`;
        }

        // 下一页
        if (page < totalPages) {
            const nextUrl = new URL(url);
            nextUrl.searchParams.set('page', page + 1);
            paginationHtml += `<a href="${nextUrl.pathname + nextUrl.search}" class="page-btn next-btn">下一页 »</a>`;
        }

        paginationHtml += '</div>';
    }

    return new Response(`
      <!DOCTYPE html>
      <html lang="zh">
      <head>
        <meta charset="UTF-8">
        <title>所有笔记 - 在线备忘录</title>
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body { 
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            padding: 20px;
          }
          .main-container {
            max-width: 1000px;
            margin: 0 auto;
            background: rgba(255, 255, 255, 0.95);
            backdrop-filter: blur(10px);
            border-radius: 20px;
            box-shadow: 0 20px 40px rgba(0,0,0,0.1);
            border: 1px solid rgba(255, 255, 255, 0.2);
            overflow: hidden;
          }
          .header { 
            background: linear-gradient(135deg, #667eea, #764ba2);
            color: white;
            padding: 30px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            position: relative;
          }
          h1 { 
            font-size: 32px;
            font-weight: 700;
            text-shadow: 0 2px 4px rgba(0,0,0,0.3);
            position: relative;
            z-index: 1;
          }
          .back-btn { 
            background: rgba(255, 255, 255, 0.2);
            color: white; 
            border: 2px solid rgba(255, 255, 255, 0.3);
            padding: 12px 24px; 
            border-radius: 12px; 
            cursor: pointer; 
            text-decoration: none; 
            font-size: 14px;
            font-weight: 600;
            transition: all 0.3s ease;
            backdrop-filter: blur(10px);
            position: relative;
            z-index: 1;
          }
          .back-btn:hover { 
            background: rgba(255, 255, 255, 0.3);
            border-color: rgba(255, 255, 255, 0.5);
            transform: translateY(-2px);
          }
          .content {
            padding: 40px;
          }
          .notes-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 20px;
            flex-wrap: wrap;
            gap: 15px;
          }
          h2 { 
            color: #2c3e50; 
            font-size: 24px;
            font-weight: 600;
            border-bottom: 3px solid #667eea;
            padding-bottom: 10px;
            display: inline-block;
            margin: 0;
          }
          .search-container {
            display: flex;
            align-items: center;
            gap: 10px;
          }
          .search-form {
            display: flex;
            align-items: center;
            gap: 8px;
          }
          .search-input {
            padding: 10px 15px;
            border: 2px solid #e1e8ed;
            border-radius: 25px;
            font-size: 14px;
            width: 250px;
            transition: all 0.3s ease;
            background: white;
          }
          .search-input:focus {
            outline: none;
            border-color: #667eea;
            box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.1);
          }
          .search-btn {
            background: linear-gradient(135deg, #667eea, #764ba2);
            color: white;
            border: none;
            padding: 10px 15px;
            border-radius: 50%;
            cursor: pointer;
            font-size: 16px;
            transition: all 0.3s ease;
            width: 40px;
            height: 40px;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .search-btn:hover {
            transform: translateY(-2px);
            box-shadow: 0 4px 15px rgba(102, 126, 234, 0.3);
          }
          .clear-search {
            color: #e74c3c;
            text-decoration: none;
            font-size: 14px;
            padding: 8px 12px;
            border-radius: 6px;
            background: rgba(231, 76, 60, 0.1);
            transition: all 0.3s ease;
          }
          .clear-search:hover {
            background: #e74c3c;
            color: white;
          }
          .sort-container {
            display: flex;
            align-items: center;
            gap: 8px;
          }
          .sort-label {
            color: #6c757d;
            font-size: 14px;
            font-weight: 500;
          }
          .sort-select {
            padding: 8px 12px;
            border: 2px solid #e1e8ed;
            border-radius: 8px;
            font-size: 14px;
            background: white;
            color: #2c3e50;
            cursor: pointer;
            transition: all 0.3s ease;
          }
          .sort-select:focus {
            outline: none;
            border-color: #667eea;
            box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.1);
          }
          ul { 
            list-style: none; 
            padding: 0; 
            display: grid;
            gap: 12px;
          }
          li { 
            background: linear-gradient(135deg, #f8f9fa, #e9ecef);
            padding: 20px;
            border-radius: 12px;
            border: 1px solid #e1e8ed;
            transition: all 0.3s ease;
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 15px;
          }
          li:hover {
            transform: translateY(-2px);
            box-shadow: 0 8px 25px rgba(0,0,0,0.1);
            border-color: #667eea;
          }
          .note-content {
            flex: 1;
            min-width: 0;
          }
          .note-link {
            text-decoration: none; 
            color: #2c3e50;
            font-weight: 600;
            font-size: 16px;
            display: block;
            margin-bottom: 8px;
          }
          .note-link:hover { 
            color: #667eea;
          }
          .note-preview {
            color: #6c757d;
            font-size: 14px;
            line-height: 1.4;
            margin-top: 5px;
            overflow: hidden;
            text-overflow: ellipsis;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
          }
          .note-meta {
            margin-top: 8px;
            display: flex;
            gap: 15px;
            flex-wrap: wrap;
          }
          .note-date {
            color: #adb5bd;
            font-size: 12px;
            background: rgba(173, 181, 189, 0.1);
            padding: 4px 8px;
            border-radius: 4px;
            font-weight: 500;
          }
          .delete-link {
            color: #e74c3c;
            text-decoration: none;
            font-size: 12px;
            padding: 6px 12px;
            border-radius: 6px;
            background: rgba(231, 76, 60, 0.1);
            transition: all 0.3s ease;
            font-weight: 500;
          }
          .delete-link:hover {
            background: #e74c3c;
            color: white;
          }
          .pagination {
            display: flex;
            justify-content: center;
            align-items: center;
            gap: 8px;
            margin-top: 30px;
            flex-wrap: wrap;
          }
          .page-btn {
            padding: 8px 12px;
            border: 2px solid #e1e8ed;
            border-radius: 8px;
            text-decoration: none;
            color: #2c3e50;
            font-weight: 500;
            transition: all 0.3s ease;
            background: white;
          }
          .page-btn:hover {
            border-color: #667eea;
            color: #667eea;
          }
          .page-btn.active {
            background: linear-gradient(135deg, #667eea, #764ba2);
            color: white;
            border-color: transparent;
          }
          .empty-state {
            text-align: center;
            color: #6c757d;
            font-style: italic;
            padding: 40px;
            background: linear-gradient(135deg, #f8f9fa, #e9ecef);
            border-radius: 12px;
            border: 2px dashed #dee2e6;
          }
          .stats {
            color: #6c757d;
            font-size: 14px;
            margin-bottom: 20px;
            text-align: center;
          }
        </style>
      </head>
      <body>
        <div class="main-container">
          <div class="header">
            <h1>📚 所有笔记</h1>
            <a href="/" class="back-btn">← 返回首页</a>
          </div>
          <div class="content">
            <div class="notes-section">
              <div class="notes-header">
                <h2>笔记列表</h2>
                <div class="search-container">
                  <form method="GET" class="search-form">
                    <input type="hidden" name="page" value="1" />
                    <input type="text" name="search" placeholder="搜索笔记..." value="${escapeHtml(searchQuery)}" class="search-input" />
                    <button type="submit" class="search-btn">🔍</button>
                    ${searchQuery ? '<a href="/notes" class="clear-search">清除</a>' : ''}
                  </form>
                  <div class="sort-container">
                    <label for="sort-select" class="sort-label">排序:</label>
                    <select name="sort" id="sort-select" class="sort-select" onchange="this.form.submit()">
                      <option value="updated" ${sortBy === 'updated' ? 'selected' : ''}>按更新时间</option>
                      <option value="created" ${sortBy === 'created' ? 'selected' : ''}>按创建时间</option>
                      <option value="title" ${sortBy === 'title' ? 'selected' : ''}>按标题</option>
                    </select>
                  </div>
                </div>
              </div>
              <div class="stats">
                共 ${totalNotes} 条笔记，第 ${page}/${totalPages} 页
              </div>
              <div class="sync-notice">
                💡 数据同步可能需要几秒钟，如果操作后没有立即看到变化，请稍等片刻或刷新页面
              </div>
              <ul>${notesListHtml || '<li class="empty-state">暂无笔记</li>'}</ul>
              ${paginationHtml}
            </div>
          </div>
        </div>
      </body>
      </html>
    `, {
        headers: {
            "content-type": "text/html; charset=utf-8",
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0"
        }
    });
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const ADMIN_PASSWORD = env.ADMIN_PASSWORD || "123456"; // 从环境变量获取密码

        // 登录处理
        if (url.pathname === '/login' && request.method === 'POST') {
            const form = await request.formData();
            const password = form.get("password");

            if (password === ADMIN_PASSWORD) {
                const sessionToken = await setSession(env);
                return new Response(null, {
                    status: 303,
                    headers: {
                        'Location': url.origin,
                        'Set-Cookie': `session=${sessionToken}; HttpOnly; Secure; SameSite=Strict; Max-Age=3600`
                    }
                });
            } else {
                return new Response(`
          <!DOCTYPE html>
          <html lang="zh">
          <head>
            <meta charset="UTF-8">
            <title>登录失败</title>
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body { 
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
          }
          .login-container { 
            background: rgba(255, 255, 255, 0.95);
            backdrop-filter: blur(10px);
            padding: 40px;
            border-radius: 20px;
            box-shadow: 0 20px 40px rgba(0,0,0,0.1);
            width: 100%;
            max-width: 400px;
            text-align: center;
            border: 1px solid rgba(255, 255, 255, 0.2);
          }
          .error { 
            color: #e74c3c; 
            background: linear-gradient(135deg, #ffe6e6, #ffcccc);
            padding: 20px; 
            border-radius: 12px; 
            margin: 20px 0;
            border-left: 4px solid #e74c3c;
            box-shadow: 0 4px 12px rgba(231, 76, 60, 0.1);
          }
          a { 
            color: #667eea; 
            text-decoration: none; 
            font-weight: 500;
            transition: color 0.3s ease;
          }
          a:hover { color: #5a6fd8; }
        </style>
          </head>
          <body>
            <div class="login-container">
              <div class="error">密码错误！</div>
              <a href="/">返回登录</a>
            </div>
          </body>
          </html>
        `, { headers: { "content-type": "text/html; charset=utf-8" } });
            }
        }

        // 登出处理
        if (url.pathname === '/logout') {
            await clearSession(request, env);
            return new Response(null, {
                status: 303,
                headers: {
                    'Location': url.origin,
                    'Set-Cookie': 'session=; HttpOnly; Secure; SameSite=Strict; Max-Age=0'
                }
            });
        }

        // 检查认证状态
        const isAuthenticated = await validateSession(request, env);

        // 如果未认证，显示登录页面
        if (!isAuthenticated) {
            return new Response(`
        <!DOCTYPE html>
        <html lang="zh">
        <head>
          <meta charset="UTF-8">
          <title>登录 - 在线备忘录</title>
          <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body { 
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
              background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
              min-height: 100vh;
              display: flex;
              align-items: center;
              justify-content: center;
              padding: 20px;
            }
            .container { 
              background: rgba(255, 255, 255, 0.95);
              backdrop-filter: blur(10px);
              padding: 40px;
              border-radius: 20px;
              box-shadow: 0 20px 40px rgba(0,0,0,0.1);
              width: 100%;
              max-width: 400px;
              text-align: center;
              border: 1px solid rgba(255, 255, 255, 0.2);
            }
            h1 { 
              color: #2c3e50; 
              margin-bottom: 30px; 
              font-size: 28px;
              font-weight: 600;
              text-shadow: 0 2px 4px rgba(0,0,0,0.1);
            }
            .form-group {
              margin-bottom: 20px;
              text-align: left;
            }
            input[type="password"] { 
              width: 100%; 
              padding: 15px 20px; 
              border: 2px solid #e1e8ed; 
              border-radius: 12px; 
              font-size: 16px;
              transition: all 0.3s ease;
              background: rgba(255, 255, 255, 0.8);
            }
            input[type="password"]:focus {
              outline: none;
              border-color: #667eea;
              box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.1);
              background: white;
            }
            button { 
              width: 100%; 
              background: linear-gradient(135deg, #667eea, #764ba2);
              color: white; 
              border: none; 
              padding: 15px; 
              border-radius: 12px; 
              cursor: pointer; 
              font-size: 16px;
              font-weight: 600;
              transition: all 0.3s ease;
              box-shadow: 0 4px 15px rgba(102, 126, 234, 0.3);
            }
            button:hover { 
              transform: translateY(-2px);
              box-shadow: 0 6px 20px rgba(102, 126, 234, 0.4);
            }
            button:active {
              transform: translateY(0);
            }
          </style>
        </head>
        <body>
          <div class="container">
            <h1>🔐 登录</h1>
            <form method="POST" action="/login">
              <input type="password" name="password" placeholder="请输入密码" required />
              <button type="submit">登录</button>
            </form>
          </div>
        </body>
        </html>
      `, { headers: { "content-type": "text/html; charset=utf-8" } });
        }

        // 删除笔记
        if (url.searchParams.has("delete") && request.method === "POST") {
            const title = url.searchParams.get("delete");
            const sanitizedTitle = validateInput(title, 200);

            console.log('Deleting note:', sanitizedTitle);

            if (!sanitizedTitle) {
                return new Response(`
                  <!DOCTYPE html>
                  <html lang="zh">
                  <head>
                    <meta charset="UTF-8">
                    <title>错误 - 在线备忘录</title>
                    <style>
                      * { margin: 0; padding: 0; box-sizing: border-box; }
                      body { 
                        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
                        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                        min-height: 100vh;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        padding: 20px;
                      }
                      .error-container { 
                        background: rgba(255, 255, 255, 0.95);
                        backdrop-filter: blur(10px);
                        padding: 40px;
                        border-radius: 20px;
                        box-shadow: 0 20px 40px rgba(0,0,0,0.1);
                        text-align: center;
                        border: 1px solid rgba(255, 255, 255, 0.2);
                      }
                      .error-icon { font-size: 48px; margin-bottom: 20px; }
                      .error-title { color: #e74c3c; font-size: 24px; margin-bottom: 15px; }
                      .error-message { color: #6c757d; margin-bottom: 25px; }
                      .back-btn { 
                        background: linear-gradient(135deg, #667eea, #764ba2);
                        color: white; 
                        text-decoration: none; 
                        padding: 12px 24px; 
                        border-radius: 8px; 
                        font-weight: 600;
                        transition: all 0.3s ease;
                      }
                      .back-btn:hover { transform: translateY(-2px); }
                    </style>
                  </head>
                  <body>
                    <div class="error-container">
                      <div class="error-icon">⚠️</div>
                      <h1 class="error-title">无效的标题</h1>
                      <p class="error-message">标题不能为空或包含无效字符</p>
                      <a href="/" class="back-btn">返回首页</a>
                    </div>
                  </body>
                  </html>
                `, {
                    status: 400,
                    headers: { "content-type": "text/html; charset=utf-8" }
                });
            }

            await env.NOTES.delete(sanitizedTitle);
            console.log('Note deleted successfully, redirecting to:', url.origin);

            // 添加缓存控制头，确保页面刷新时获取最新数据
            return new Response(null, {
                status: 303,
                headers: {
                    'Location': url.origin,
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    'Pragma': 'no-cache',
                    'Expires': '0'
                }
            });
        }

        // 保存笔记
        if (request.method === "POST") {
            const form = await request.formData();
            const title = form.get("title");
            const content = form.get("content");

            const sanitizedTitle = validateInput(title, 200);
            const sanitizedContent = validateInput(content, 10000);

            if (!sanitizedTitle) {
                return new Response(`
                  <!DOCTYPE html>
                  <html lang="zh">
                  <head>
                    <meta charset="UTF-8">
                    <title>错误 - 在线备忘录</title>
                    <style>
                      * { margin: 0; padding: 0; box-sizing: border-box; }
                      body { 
                        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
                        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                        min-height: 100vh;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        padding: 20px;
                      }
                      .error-container { 
                        background: rgba(255, 255, 255, 0.95);
                        backdrop-filter: blur(10px);
                        padding: 40px;
                        border-radius: 20px;
                        box-shadow: 0 20px 40px rgba(0,0,0,0.1);
                        text-align: center;
                        border: 1px solid rgba(255, 255, 255, 0.2);
                      }
                      .error-icon { font-size: 48px; margin-bottom: 20px; }
                      .error-title { color: #e74c3c; font-size: 24px; margin-bottom: 15px; }
                      .error-message { color: #6c757d; margin-bottom: 25px; }
                      .back-btn { 
                        background: linear-gradient(135deg, #667eea, #764ba2);
                        color: white; 
                        text-decoration: none; 
                        padding: 12px 24px; 
                        border-radius: 8px; 
                        font-weight: 600;
                        transition: all 0.3s ease;
                      }
                      .back-btn:hover { transform: translateY(-2px); }
                    </style>
                  </head>
                  <body>
                    <div class="error-container">
                      <div class="error-icon">⚠️</div>
                      <h1 class="error-title">标题不能为空</h1>
                      <p class="error-message">请输入一个有效的笔记标题</p>
                      <a href="/" class="back-btn">返回首页</a>
                    </div>
                  </body>
                  </html>
                `, {
                    status: 400,
                    headers: { "content-type": "text/html; charset=utf-8" }
                });
            }

            // 检查是否是编辑现有笔记
            const existingDataStr = await env.NOTES.get(sanitizedTitle) || "";
            let noteData;

            try {
                const existingData = JSON.parse(existingDataStr);
                noteData = {
                    content: sanitizedContent,
                    createdAt: existingData.createdAt,
                    updatedAt: new Date().toISOString()
                };
            } catch (e) {
                // 新笔记或旧格式
                const now = new Date().toISOString();
                noteData = {
                    content: sanitizedContent,
                    createdAt: now,
                    updatedAt: now
                };
            }

            await env.NOTES.put(sanitizedTitle, JSON.stringify(noteData));

            // 添加缓存控制头，确保页面刷新时获取最新数据
            return new Response(null, {
                status: 303,
                headers: {
                    'Location': url.origin,
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    'Pragma': 'no-cache',
                    'Expires': '0'
                }
            });
        }

        // 处理笔记列表页面
        if (url.pathname === '/notes') {
            return await handleNotesListPage(request, env, url);
        }

        // 展示首页 / 笔记详情
        const allKeys = await env.NOTES.list();
        const searchQuery = url.searchParams.get("search") || "";
        const sortBy = url.searchParams.get("sort") || "updated";

        // 过滤笔记
        let filteredNotes = allKeys.keys;
        if (searchQuery) {
            filteredNotes = allKeys.keys.filter(note =>
                note.name.toLowerCase().includes(searchQuery.toLowerCase())
            );
        }

        // 排序笔记
        filteredNotes = await sortNotes(filteredNotes, sortBy, env);

        // 首页只显示最近3条笔记
        const recentNotes = filteredNotes.slice(0, 3);
        const totalNotes = filteredNotes.length;

        let notesListHtml = "";
        for (const k of recentNotes) {
            notesListHtml += await generateNoteHtml(k, env);
        }

        // 如果没有笔记，显示空状态
        if (totalNotes === 0) {
            notesListHtml = '<li class="empty-state">还没有笔记，创建你的第一条笔记吧！</li>';
        }

        let editorHtml = "";
        if (url.searchParams.has("title")) {
            const title = url.searchParams.get("title");
            const sanitizedTitle = validateInput(title, 200);
            const noteDataStr = await env.NOTES.get(sanitizedTitle) || "";
            let content;

            try {
                const noteData = JSON.parse(noteDataStr);
                content = noteData.content || "";
            } catch (e) {
                // 兼容旧格式
                content = noteDataStr;
            }

            const escapedTitle = escapeHtml(sanitizedTitle);
            const escapedContent = escapeHtml(content);
            editorHtml = `
        <h2>编辑笔记：${escapedTitle}</h2>
        <form method="POST">
          <input type="hidden" name="title" value="${escapedTitle}" />
          <div class="form-group">
            <textarea name="content" placeholder="内容">${escapedContent}</textarea>
            <div class="char-count">${content.length}/10000</div>
          </div>
          <button type="submit">保存</button>
        </form>
      `;
        } else {
            editorHtml = `
        <h2>新建笔记</h2>
        <form method="POST">
          <div class="form-group">
            <input type="text" name="title" placeholder="标题" required maxlength="200" />
            <div class="char-count">0/200</div>
          </div>
          <div class="form-group">
            <textarea name="content" placeholder="内容" maxlength="10000"></textarea>
            <div class="char-count">0/10000</div>
          </div>
          <button type="submit">保存</button>
        </form>
      `;
        }

        return new Response(`
      <!DOCTYPE html>
      <html lang="zh">
      <head>
        <meta charset="UTF-8">
        <title>在线备忘录</title>
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body { 
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            padding: 20px;
          }
          .main-container {
            max-width: 900px;
            margin: 0 auto;
            background: rgba(255, 255, 255, 0.95);
            backdrop-filter: blur(10px);
            border-radius: 20px;
            box-shadow: 0 20px 40px rgba(0,0,0,0.1);
            border: 1px solid rgba(255, 255, 255, 0.2);
            overflow: hidden;
          }
          .header { 
            background: linear-gradient(135deg, #667eea, #764ba2);
            color: white;
            padding: 30px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            position: relative;
          }
          .header::before {
            content: '';
            position: absolute;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><pattern id="grain" width="100" height="100" patternUnits="userSpaceOnUse"><circle cx="25" cy="25" r="1" fill="white" opacity="0.1"/><circle cx="75" cy="75" r="1" fill="white" opacity="0.1"/><circle cx="50" cy="10" r="0.5" fill="white" opacity="0.1"/><circle cx="10" cy="60" r="0.5" fill="white" opacity="0.1"/><circle cx="90" cy="40" r="0.5" fill="white" opacity="0.1"/></pattern></defs><rect width="100" height="100" fill="url(%23grain)"/></svg>');
            opacity: 0.3;
          }
          h1 { 
            font-size: 32px;
            font-weight: 700;
            text-shadow: 0 2px 4px rgba(0,0,0,0.3);
            position: relative;
            z-index: 1;
          }
          .logout-btn { 
            background: rgba(255, 255, 255, 0.2);
            color: white; 
            border: 2px solid rgba(255, 255, 255, 0.3);
            padding: 12px 24px; 
            border-radius: 12px; 
            cursor: pointer; 
            text-decoration: none; 
            font-size: 14px;
            font-weight: 600;
            transition: all 0.3s ease;
            backdrop-filter: blur(10px);
            position: relative;
            z-index: 1;
          }
          .logout-btn:hover { 
            background: rgba(255, 255, 255, 0.3);
            border-color: rgba(255, 255, 255, 0.5);
            transform: translateY(-2px);
          }
          .content {
            padding: 40px;
          }
          .notes-section {
            margin-bottom: 40px;
          }
          .notes-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 20px;
            flex-wrap: wrap;
            gap: 15px;
          }
          h2 { 
            color: #2c3e50; 
            font-size: 24px;
            font-weight: 600;
            border-bottom: 3px solid #667eea;
            padding-bottom: 10px;
            display: inline-block;
            margin: 0;
          }
          .search-container {
            display: flex;
            align-items: center;
            gap: 10px;
          }
          .search-form {
            display: flex;
            align-items: center;
            gap: 8px;
          }
          .search-input {
            padding: 10px 15px;
            border: 2px solid #e1e8ed;
            border-radius: 25px;
            font-size: 14px;
            width: 250px;
            transition: all 0.3s ease;
            background: white;
          }
          .search-input:focus {
            outline: none;
            border-color: #667eea;
            box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.1);
          }
          .search-btn {
            background: linear-gradient(135deg, #667eea, #764ba2);
            color: white;
            border: none;
            padding: 10px 15px;
            border-radius: 50%;
            cursor: pointer;
            font-size: 16px;
            transition: all 0.3s ease;
            width: 40px;
            height: 40px;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .search-btn:hover {
            transform: translateY(-2px);
            box-shadow: 0 4px 15px rgba(102, 126, 234, 0.3);
          }
          .clear-search {
            color: #e74c3c;
            text-decoration: none;
            font-size: 14px;
            padding: 8px 12px;
            border-radius: 6px;
            background: rgba(231, 76, 60, 0.1);
            transition: all 0.3s ease;
          }
          .clear-search:hover {
            background: #e74c3c;
            color: white;
          }
          .sort-container {
            display: flex;
            align-items: center;
            gap: 8px;
          }
          .sort-label {
            color: #6c757d;
            font-size: 14px;
            font-weight: 500;
          }
          .sort-select {
            padding: 8px 12px;
            border: 2px solid #e1e8ed;
            border-radius: 8px;
            font-size: 14px;
            background: white;
            color: #2c3e50;
            cursor: pointer;
            transition: all 0.3s ease;
          }
          .sort-select:focus {
            outline: none;
            border-color: #667eea;
            box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.1);
          }
          ul { 
            list-style: none; 
            padding: 0; 
            display: grid;
            gap: 12px;
          }
          li { 
            background: linear-gradient(135deg, #f8f9fa, #e9ecef);
            padding: 20px;
            border-radius: 12px;
            border: 1px solid #e1e8ed;
            transition: all 0.3s ease;
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 15px;
          }
          li:hover {
            transform: translateY(-2px);
            box-shadow: 0 8px 25px rgba(0,0,0,0.1);
            border-color: #667eea;
          }
          .note-content {
            flex: 1;
            min-width: 0;
          }
          .note-link {
            text-decoration: none; 
            color: #2c3e50;
            font-weight: 600;
            font-size: 16px;
            display: block;
            margin-bottom: 8px;
          }
          .note-link:hover { 
            color: #667eea;
          }
          .note-preview {
            color: #6c757d;
            font-size: 14px;
            line-height: 1.4;
            margin-top: 5px;
            overflow: hidden;
            text-overflow: ellipsis;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
          }
          .note-meta {
            margin-top: 8px;
            display: flex;
            gap: 15px;
            flex-wrap: wrap;
          }
          .note-date {
            color: #adb5bd;
            font-size: 12px;
            background: rgba(173, 181, 189, 0.1);
            padding: 4px 8px;
            border-radius: 4px;
            font-weight: 500;
          }
          .delete-link {
            color: #e74c3c;
            text-decoration: none;
            font-size: 12px;
            padding: 6px 12px;
            border-radius: 6px;
            background: rgba(231, 76, 60, 0.1);
            transition: all 0.3s ease;
            font-weight: 500;
          }
          .delete-link:hover {
            background: #e74c3c;
            color: white;
          }
          .editor-section {
            background: linear-gradient(135deg, #f8f9fa, #e9ecef);
            padding: 30px;
            border-radius: 16px;
            border: 1px solid #e1e8ed;
          }
          .editor-section h2 {
            margin-bottom: 25px;
            color: #2c3e50;
          }
          .form-group {
            margin-bottom: 20px;
          }
          input[type="text"] { 
            width: 100%; 
            padding: 15px 20px; 
            border: 2px solid #e1e8ed; 
            border-radius: 12px; 
            font-size: 16px;
            transition: all 0.3s ease;
            background: white;
          }
          input[type="text"]:focus {
            outline: none;
            border-color: #667eea;
            box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.1);
          }
          textarea { 
            width: 100%; 
            height: 250px; 
            padding: 20px; 
            font-size: 16px; 
            border: 2px solid #e1e8ed; 
            border-radius: 12px; 
            resize: vertical;
            transition: all 0.3s ease;
            background: white;
            font-family: inherit;
          }
          textarea:focus {
            outline: none;
            border-color: #667eea;
            box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.1);
          }
          button { 
            background: linear-gradient(135deg, #667eea, #764ba2);
            color: white; 
            border: none; 
            padding: 15px 30px; 
            border-radius: 12px; 
            cursor: pointer; 
            font-size: 16px;
            font-weight: 600;
            transition: all 0.3s ease;
            box-shadow: 0 4px 15px rgba(102, 126, 234, 0.3);
          }
          button:hover { 
            transform: translateY(-2px);
            box-shadow: 0 6px 20px rgba(102, 126, 234, 0.4);
          }
          button:active {
            transform: translateY(0);
          }
          .char-count { 
            font-size: 12px; 
            color: #666; 
            text-align: right; 
            margin-top: 5px; 
            font-weight: 500;
          }
          .header-actions {
            display: flex;
            align-items: center;
            gap: 10px;
          }
          .view-all-btn {
            background: linear-gradient(135deg, #28a745, #20c997);
            color: white;
            text-decoration: none;
            padding: 10px 20px;
            border-radius: 8px;
            font-weight: 600;
            font-size: 14px;
            transition: all 0.3s ease;
            box-shadow: 0 2px 8px rgba(40, 167, 69, 0.3);
          }
          .view-all-btn:hover {
            transform: translateY(-2px);
            box-shadow: 0 4px 15px rgba(40, 167, 69, 0.4);
          }
          .new-note-btn {
            background: linear-gradient(135deg, #667eea, #764ba2);
            color: white;
            text-decoration: none;
            padding: 10px 20px;
            border-radius: 8px;
            font-weight: 600;
            font-size: 14px;
            transition: all 0.3s ease;
            box-shadow: 0 2px 8px rgba(102, 126, 234, 0.3);
          }
          .new-note-btn:hover {
            transform: translateY(-2px);
            box-shadow: 0 4px 15px rgba(102, 126, 234, 0.4);
          }
          html {
            scroll-behavior: smooth;
          }
          .stats {
            color: #6c757d;
            font-size: 14px;
            margin-bottom: 15px;
            text-align: center;
            background: rgba(108, 117, 125, 0.1);
            padding: 8px 16px;
            border-radius: 8px;
            font-weight: 500;
          }
          .sync-notice {
            background: linear-gradient(135deg, #fff3cd, #ffeaa7);
            color: #856404;
            padding: 10px 16px;
            border-radius: 8px;
            margin-bottom: 20px;
            font-size: 14px;
            text-align: center;
            border-left: 4px solid #ffc107;
            font-weight: 500;
          }
          .empty-state {
            text-align: center;
            color: #6c757d;
            font-style: italic;
            padding: 40px;
            background: linear-gradient(135deg, #f8f9fa, #e9ecef);
            border-radius: 12px;
            border: 2px dashed #dee2e6;
          }
        </style>
        <script>
          // 字符计数功能
          function updateCharCount(textarea, maxLength) {
            const count = textarea.value.length;
            const counter = textarea.nextElementSibling;
            if (counter && counter.classList.contains('char-count')) {
              counter.textContent = count + '/' + maxLength;
              if (count > maxLength * 0.9) {
                counter.style.color = '#dc3545';
              } else {
                counter.style.color = '#666';
              }
            }
          }
          
          // 页面加载时绑定事件
          document.addEventListener('DOMContentLoaded', function() {
            const titleInput = document.querySelector('input[name="title"]');
            const contentTextarea = document.querySelector('textarea[name="content"]');
            
            if (titleInput) {
              titleInput.addEventListener('input', function() {
                updateCharCount(this, 200);
              });
            }
            
            if (contentTextarea) {
              contentTextarea.addEventListener('input', function() {
                updateCharCount(this, 10000);
              });
            }
          });
        </script>
      </head>
      <body>
        <div class="main-container">
          <div class="header">
            <h1>📝 在线备忘录</h1>
            <a href="/logout" class="logout-btn">登出</a>
          </div>
          <div class="content">
            <div class="notes-section">
              <div class="notes-header">
                <h2>最近笔记</h2>
                <div class="header-actions">
                  <a href="/notes" class="view-all-btn">查看所有笔记 →</a>
                  <a href="#editor" class="new-note-btn">+ 新建笔记</a>
                </div>
              </div>
              ${totalNotes > 0 ? `<div class="stats">共 ${totalNotes} 条笔记，显示最近 ${Math.min(3, totalNotes)} 条</div>` : ''}
              <div class="sync-notice">
                💡 数据同步可能需要几秒钟，如果操作后没有立即看到变化，请稍等片刻或刷新页面
              </div>
              <ul>${notesListHtml}</ul>
            </div>
            <div class="editor-section" id="editor">
              ${editorHtml}
            </div>
          </div>
        </div>
      </body>
      </html>
    `, {
            headers: {
                "content-type": "text/html; charset=utf-8",
                "Cache-Control": "no-cache, no-store, must-revalidate",
                "Pragma": "no-cache",
                "Expires": "0"
            }
        });
    }
};

