const puppeteer = require('puppeteer');

/**
 * Adds LinkedIn connections for a specific company and role
 * @param {Object} options - Configuration options
 * @param {string} options.companyName - Name of the company to search
 * @param {string} options.role - Job role/title to filter by
 * @param {number} options.count - Number of people to add
 * @param {string} options.email - LinkedIn email
 * @param {string} options.password - LinkedIn password
 * @param {Object} options.db - Database connection (knex instance)
 * @returns {Promise<Object>} Result object with added count, errors, and names of added people
 */
async function addLinkedInConnections({ companyName, role, count, email, password, db }) {
  // Configuration from environment variables
  const headlessMode = process.env.HEADLESS === 'true';
  const slowMo = process.env.SLOW_MO ? parseInt(process.env.SLOW_MO) : 50;
  const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  
  let browser = null;
  let page = null;
  const errors = [];
  let added = 0;
  const addedNames = [];

  try {
    // ============================================
    // BROWSER SETUP
    // ============================================
    console.log('Launching browser...');
    
    const launchOptions = {
      headless: headlessMode,
      slowMo: headlessMode ? 0 : slowMo,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--disable-dev-shm-usage'
      ],
      ignoreHTTPSErrors: true,
      defaultViewport: null
    };
    
    // Use system Chrome if available, otherwise use bundled Chromium
    try {
      const fs = require('fs');
      // Common Chrome/Chromium paths to check (in order of preference)
      const chromePaths = [
        chromePath, // User-specified path
        '/usr/bin/google-chrome', // Render/Ubuntu
        '/usr/bin/chromium-browser', // Alternative Render path
        '/usr/bin/chromium', // Another alternative
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' // macOS default
      ];
      
      for (const path of chromePaths) {
        if (fs.existsSync(path)) {
          launchOptions.executablePath = path;
          console.log(`Using Chrome at: ${path}`);
          break;
        }
      }
    } catch (e) {
      // Use bundled Chromium if Chrome check fails
      console.log('Using bundled Chromium (no system Chrome found)');
    }
    
    browser = await puppeteer.launch(launchOptions);
    
    // Set up browser event handlers
    browser.on('disconnected', () => {
      console.log('⚠️  Browser disconnected');
    });

    if (!browser.isConnected()) {
      throw new Error('Browser failed to connect');
    }

    // ============================================
    // PAGE SETUP
    // ============================================
    page = await browser.newPage();
    
    // Configure page to appear more like a real browser
    await page.setViewport({ width: 1920, height: 1080 });
    await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
    
    // Remove webdriver property to avoid detection
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => false,
      });
    });

    // ============================================
    // LOGIN PROCESS
    // ============================================
    console.log('Navigating to LinkedIn login...');
    await page.goto('https://www.linkedin.com/login', {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });
    
    await page.waitForTimeout(2000);

    // Wait for and fill login form
    console.log('Logging in...');
    const usernameField = await page.waitForSelector('#username', { timeout: 15000 });
    const passwordField = await page.waitForSelector('#password', { timeout: 15000 });
    
    await usernameField.click({ clickCount: 3 });
    await usernameField.type(email, { delay: 100 });
    
    await passwordField.click({ clickCount: 3 });
    await passwordField.type(password, { delay: 100 });
    
    // Submit login and wait for navigation
    const navigationPromise = Promise.race([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null),
      page.waitForFunction(() => {
        return !window.location.href.includes('/login') && 
               !window.location.href.includes('/checkpoint');
      }, { timeout: 30000 }).catch(() => null),
    ]);
    
    await page.click('button[type="submit"]');
    await navigationPromise;
    await page.waitForTimeout(3000);

    // Verify login success
    const currentUrl = page.url();
    if (currentUrl.includes('/login') || currentUrl.includes('/checkpoint')) {
      throw new Error('Login failed. Please check your credentials or complete any security challenges.');
    }
    console.log('✓ Login successful');

    // ============================================
    // SEARCH FOR PEOPLE
    // ============================================
    console.log(`Searching for ${role} at ${companyName}...`);
    
    const searchQuery = encodeURIComponent(`${role} at ${companyName}`);
    const searchUrl = `https://www.linkedin.com/search/results/people/?keywords=${searchQuery}`;
    
    await page.goto(searchUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });
    
    // Wait for search results to load
    await page.waitForTimeout(5000);
    
    try {
      await page.waitForSelector('.reusable-search__result-container, li.reusable-search__result-container', { 
        timeout: 15000 
      });
    } catch (e) {
      console.log('Search results container not found, continuing...');
    }
    
    await page.waitForTimeout(3000);

    // ============================================
    // FIND CONNECT LINKS
    // ============================================
    console.log('Looking for Connect links...');
    
    let connectLinks = [];
    
    // Try up to 3 times to find Connect links
    for (let attempt = 1; attempt <= 3; attempt++) {
      const count = await page.evaluate(() => {
        const allLinks = Array.from(document.querySelectorAll('a'));
        let connectCount = 0;
        
        allLinks.forEach((link, index) => {
          const text = (link.textContent || '').trim();
          const spans = Array.from(link.querySelectorAll('span'))
            .map(s => s.textContent?.trim())
            .join(' ');
          const allText = (text + ' ' + spans).toLowerCase();
          
          // Check if this is a Connect link (not already connected/pending)
          const isConnectLink = allText.includes('connect') && 
                               !allText.includes('connected') && 
                               !allText.includes('pending');
          
          // Must be visible and have button-like styling
          const isVisible = link.offsetParent !== null;
          const hasButtonStyle = link.className.includes('button') || 
                                link.className.includes('artdeco-button') ||
                                link.getAttribute('role') === 'button';
          
          if (isConnectLink && isVisible && (hasButtonStyle || text.trim() === 'Connect')) {
            link.setAttribute('data-connect-link', 'true');
            link.setAttribute('data-connect-index', index.toString());
            connectCount++;
          }
        });
        
        return connectCount;
      });
      
      if (count > 0) {
        connectLinks = await page.$$('a[data-connect-link="true"]');
        console.log(`✓ Found ${connectLinks.length} Connect links`);
        break;
      }
      
      if (attempt < 3) {
        await page.waitForTimeout(2000);
      }
    }
    
    // ============================================
    // CLICK CONNECT LINKS AND HANDLE MODALS
    // ============================================
    // Keep processing pages until we've added the requested count
    while (added < count) {
      // If no Connect links found on current page, try next page
      if (connectLinks.length === 0) {
        console.log(`⚠️  No Connect links found on this page. Added ${added} so far, need ${count - added} more.`);
        console.log('Checking for "Next" button...');
        
        // Try to go to next page
        const nextButtonInfo = await page.evaluate(() => {
          // First try data-testid (most reliable)
          let nextButton = document.querySelector('button[data-testid="pagination-controls-next-button-visible"]');
          
          if (!nextButton) {
            // Fallback: Look for "Next" button in pagination
            nextButton = Array.from(document.querySelectorAll('button, a')).find(el => {
              const text = (el.textContent || '').trim();
              const ariaLabel = (el.getAttribute('aria-label') || '').trim();
              return (text === 'Next' || text.includes('Next') || ariaLabel === 'Next') && el.offsetParent !== null;
            });
          }
          
          if (nextButton && nextButton.offsetParent !== null) {
            nextButton.setAttribute('data-next-page', 'true');
            return { found: true, testId: nextButton.getAttribute('data-testid') || 'none' };
          }
          return { found: false, testId: 'none' };
        });
        
        if (nextButtonInfo.found) {
          console.log(`Found "Next" button (data-testid: ${nextButtonInfo.testId}), clicking...`);
          const nextButton = await page.$('[data-next-page="true"]');
          
          if (nextButton) {
            await nextButton.click();
            await page.waitForTimeout(3000); // Wait for next page to load
            
            // Re-find Connect links on the new page
            console.log('Looking for Connect links on next page...');
            connectLinks = [];
            
            // Try to find Connect links on new page
            for (let attempt = 1; attempt <= 3; attempt++) {
              const count = await page.evaluate(() => {
                const allLinks = Array.from(document.querySelectorAll('a'));
                let connectCount = 0;
                
                allLinks.forEach((link, index) => {
                  const text = (link.textContent || '').trim();
                  const spans = Array.from(link.querySelectorAll('span'))
                    .map(s => s.textContent?.trim())
                    .join(' ');
                  const allText = (text + ' ' + spans).toLowerCase();
                  
                  const isConnectLink = allText.includes('connect') && 
                                       !allText.includes('connected') && 
                                       !allText.includes('pending');
                  
                  const isVisible = link.offsetParent !== null;
                  const hasButtonStyle = link.className.includes('button') || 
                                        link.className.includes('artdeco-button') ||
                                        link.getAttribute('role') === 'button';
                  
                  if (isConnectLink && isVisible && (hasButtonStyle || text.trim() === 'Connect')) {
                    link.setAttribute('data-connect-link', 'true');
                    link.setAttribute('data-connect-index', index.toString());
                    connectCount++;
                  }
                });
                
                return connectCount;
              });
              
              if (count > 0) {
                connectLinks = await page.$$('a[data-connect-link="true"]');
                console.log(`✓ Found ${connectLinks.length} Connect links on next page`);
                break;
              }
              
              if (attempt < 3) {
                await page.waitForTimeout(2000);
              }
            }
            
            if (connectLinks.length === 0) {
              console.log('No Connect links found on next page either. Stopping.');
              break;
            }
            
            // Continue with the new links
            continue;
          } else {
            console.log('⚠️  Next button element not found after marking');
          }
        } else {
          console.log('⚠️  No "Next" button found. Reached end of results.');
          // Debug: show what pagination buttons exist
          const paginationInfo = await page.evaluate(() => {
            const buttons = Array.from(document.querySelectorAll('button, a'));
            const paginationButtons = buttons.filter(btn => {
              const text = (btn.textContent || '').trim();
              return text.includes('Next') || text.match(/^\d+$/) || text === 'Previous';
            }).slice(0, 10).map(btn => ({
              text: (btn.textContent || '').trim(),
              dataTestId: btn.getAttribute('data-testid') || 'none',
              visible: btn.offsetParent !== null
            }));
            return paginationButtons;
          });
          console.log('Debug - Pagination buttons found:', JSON.stringify(paginationInfo, null, 2));
          break;
        }
      }
      
      // Limit to remaining count needed
      const remaining = count - added;
      const linksToClick = connectLinks.slice(0, remaining);
      
      // Check if we have valid Connect links (not all are Pending/Connected)
      const validLinks = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[data-connect-link="true"]'));
        return links.filter(link => {
          const text = (link.textContent || '').trim();
          return !text.includes('Connected') && !text.includes('Pending') && link.offsetParent !== null;
        }).length;
      });
      
      if (linksToClick.length === 0 || validLinks === 0) {
        console.log(`No more valid Connect links on this page. Added ${added} so far, need ${count - added} more.`);
        
        // Try to go to next page - use data-testid selector (more reliable)
        const hasNextPage = await page.evaluate(() => {
          // First try data-testid (most reliable)
          let nextButton = document.querySelector('button[data-testid="pagination-controls-next-button-visible"]');
          
          if (!nextButton) {
            // Fallback: Look for "Next" button in pagination
            nextButton = Array.from(document.querySelectorAll('button, a')).find(el => {
              const text = (el.textContent || '').trim();
              const ariaLabel = (el.getAttribute('aria-label') || '').trim();
              return (text === 'Next' || text.includes('Next') || ariaLabel === 'Next') && el.offsetParent !== null;
            });
          }
          
          if (nextButton && nextButton.offsetParent !== null) {
            nextButton.setAttribute('data-next-page', 'true');
            return true;
          }
          return false;
        });
        
        if (nextButtonInfo.found) {
          console.log(`✓ Found "Next" button (data-testid: ${nextButtonInfo.testId}), clicking...`);
          const nextButton = await page.$('[data-next-page="true"]');
          
          if (nextButton) {
            await nextButton.click();
            console.log('✓ Clicked "Next" button, waiting for page to load...');
            await page.waitForTimeout(3000); // Wait for next page to load
            
            // Re-find Connect links on the new page
            console.log('Looking for Connect links on next page...');
            connectLinks = [];
            
            // Try to find Connect links on new page
            for (let attempt = 1; attempt <= 3; attempt++) {
              const count = await page.evaluate(() => {
                const allLinks = Array.from(document.querySelectorAll('a'));
                let connectCount = 0;
                
                allLinks.forEach((link, index) => {
                  const text = (link.textContent || '').trim();
                  const spans = Array.from(link.querySelectorAll('span'))
                    .map(s => s.textContent?.trim())
                    .join(' ');
                  const allText = (text + ' ' + spans).toLowerCase();
                  
                  const isConnectLink = allText.includes('connect') && 
                                       !allText.includes('connected') && 
                                       !allText.includes('pending');
                  
                  const isVisible = link.offsetParent !== null;
                  const hasButtonStyle = link.className.includes('button') || 
                                        link.className.includes('artdeco-button') ||
                                        link.getAttribute('role') === 'button';
                  
                  if (isConnectLink && isVisible && (hasButtonStyle || text.trim() === 'Connect')) {
                    link.setAttribute('data-connect-link', 'true');
                    link.setAttribute('data-connect-index', index.toString());
                    connectCount++;
                  }
                });
                
                return connectCount;
              });
              
              if (count > 0) {
                connectLinks = await page.$$('a[data-connect-link="true"]');
                console.log(`✓ Found ${connectLinks.length} Connect links on next page`);
                break;
              }
              
              if (attempt < 3) {
                await page.waitForTimeout(2000);
              }
            }
            
            if (connectLinks.length === 0) {
              console.log('No more Connect links found. Stopping.');
              break;
            }
            
            // Continue with the new links
            continue;
          }
        } else {
          console.log('No "Next" button found. Reached end of results.');
          break;
        }
      }
      
      console.log(`Will attempt to add ${linksToClick.length} more connections (${added}/${count} total)`);

      let skippedCount = 0;
      for (let i = 0; i < linksToClick.length; i++) {
        try {
          console.log(`[${i + 1}/${linksToClick.length}] Adding connection...`);
          
          // Get fresh reference to link (in case DOM changed)
          let link = linksToClick[i];
          try {
            const isInDOM = await link.evaluate(el => document.contains(el));
            if (!isInDOM) {
              const currentLinks = await page.$$('a[data-connect-link="true"]');
              if (i >= currentLinks.length) break;
              link = currentLinks[i];
            }
          } catch (e) {
            const currentLinks = await page.$$('a[data-connect-link="true"]');
            if (i >= currentLinks.length) break;
            link = currentLinks[i];
          }
          
          // Scroll link into view and verify it's clickable
          await link.scrollIntoView({ block: 'center' });
          await page.waitForTimeout(500);
          
          // Extract the person's name from the search result container
          let personName = 'Unknown';
          try {
            personName = await link.evaluate((linkEl) => {
              // Strategy 1: Check the Connect link's aria-label (most reliable - contains "Invite [Name] to connect")
              const ariaLabel = linkEl.getAttribute('aria-label') || '';
              if (ariaLabel) {
                // Extract name from "Invite [Name] to connect" pattern
                const match = ariaLabel.match(/Invite\s+(.+?)\s+to\s+connect/i);
                if (match && match[1]) {
                  return match[1].trim();
                }
              }
              
              // Find the parent search result container
              let container = linkEl.closest('[role="listitem"]') ||
                             linkEl.closest('.reusable-search__result-container') || 
                             linkEl.closest('li.reusable-search__result-container') ||
                             linkEl.closest('[class*="search-result"]') ||
                             linkEl.closest('[class*="entity-result"]');
              
              // If not found, traverse up the DOM
              if (!container) {
                let parent = linkEl.parentElement;
                let depth = 0;
                while (parent && depth < 20) {
                  const role = parent.getAttribute('role');
                  const classList = Array.from(parent.classList || []);
                  const className = String(parent.className || '');
                  const tagName = parent.tagName || '';
                  
                  // Look for result containers
                  if (role === 'listitem' ||
                      classList.some(cls => cls.includes('result') || cls.includes('entity') || cls.includes('search')) ||
                      className.includes('result') || className.includes('entity') || className.includes('search') ||
                      (tagName === 'LI' && className.includes('reusable'))) {
                    container = parent;
                    break;
                  }
                  parent = parent.parentElement;
                  depth++;
                }
              }
              
              if (!container) {
                return 'Unknown';
              }
              
              // Strategy 2: Look for link with data-view-name="search-result-lockup-title" (new LinkedIn structure)
              const titleLink = container.querySelector('a[data-view-name="search-result-lockup-title"]');
              if (titleLink) {
                const name = titleLink.textContent?.trim();
                if (name && name.length > 0 && name.length < 100 && !name.toLowerCase().includes('connect')) {
                  return name;
                }
              }
              
              // Strategy 3: Look for entity-result__title-text (older LinkedIn selector)
              const titleText = container.querySelector('.entity-result__title-text');
              if (titleText) {
                const name = titleText.textContent?.trim();
                if (name && name.length > 0 && name.length < 100 && !name.toLowerCase().includes('connect')) {
                  return name;
                }
              }
              
              // Strategy 4: Look for entity-result__title-link
              const entityTitleLink = container.querySelector('.entity-result__title-link');
              if (entityTitleLink) {
                const name = entityTitleLink.textContent?.trim();
                if (name && name.length > 0 && name.length < 100 && !name.toLowerCase().includes('connect')) {
                  return name;
                }
              }
              
              // Strategy 5: Find all links with /in/ in href and get the first one that looks like a name
              const profileLinks = Array.from(container.querySelectorAll('a[href*="/in/"]'));
              for (const profileLink of profileLinks) {
                const href = profileLink.getAttribute('href') || '';
                // Skip if it's the Connect link itself or invitation links
                if (href.includes('connect') || href.includes('invitation') || href.includes('messaging') || 
                    href.includes('voyager') || href.includes('preload') || profileLink === linkEl) continue;
                
                const name = profileLink.textContent?.trim();
                // Name should be reasonable length and not contain common button text
                if (name && name.length > 0 && name.length < 100 && 
                    !name.toLowerCase().includes('connect') &&
                    !name.toLowerCase().includes('message') &&
                    !name.toLowerCase().includes('more') &&
                    !name.toLowerCase().includes('view') &&
                    name.split(' ').length <= 4 && // Likely a name if 1-4 words
                    name.split(' ').length >= 1) {
                  return name;
                }
              }
              
              // Strategy 6: Look for h3 or heading elements with text that looks like a name
              const headings = Array.from(container.querySelectorAll('h3, h2, h4'));
              for (const heading of headings) {
                const name = heading.textContent?.trim();
                if (name && name.length > 0 && name.length < 100 && 
                    !name.toLowerCase().includes('connect') &&
                    !name.toLowerCase().includes('message') &&
                    !name.toLowerCase().includes('more') &&
                    name.split(' ').length <= 4 &&
                    name.split(' ').length >= 1) {
                  // Check if it looks like a name (has at least one capital letter)
                  if (/[A-Z]/.test(name)) {
                    return name;
                  }
                }
              }
              
              return 'Unknown';
            });
          } catch (nameError) {
            console.log(`  ⚠️  Could not extract name: ${nameError.message}`);
          }
          
          if (personName === 'Unknown') {
            console.log(`  ⚠️  Warning: Could not extract name for this connection`);
          } else {
            console.log(`  📝 Extracted name: ${personName}`);
          }
          
          const linkInfo = await link.evaluate(el => {
            const style = window.getComputedStyle(el);
            const text = (el.textContent || '').trim();
            return {
              visible: style.display !== 'none' && 
                      style.visibility !== 'hidden' && 
                      el.offsetParent !== null,
              text: text
            };
          });

          if (!linkInfo.visible || 
              linkInfo.text.includes('Connected') || 
              linkInfo.text.includes('Pending')) {
            console.log(`  ⏭️  Skipping (${linkInfo.text})`);
            skippedCount++;
            
            // If all links are invalid, break and try next page
            if (skippedCount === linksToClick.length) {
              console.log('  All links on this page are invalid (Connected/Pending), moving to next page...');
              break;
            }
            continue;
          }

        // Click the Connect link
        try {
          await link.click({ delay: 50 });
        } catch (clickError) {
          // Fallback: click using coordinates
          const box = await link.boundingBox();
          if (box) {
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
          } else {
            console.log(`  ⚠️  Could not click link, skipping...`);
            continue;
          }
        }
        
        await page.waitForTimeout(1500);

        // ============================================
        // HANDLE MODAL: CLICK "SEND WITHOUT A NOTE"
        // ============================================
        try {
          // Wait for modal to appear (1 second)
          await page.waitForTimeout(1000);
          
          // Use keyboard navigation: Tab 3 times to navigate to "Send without a note" button, then Enter to click
          console.log('  Navigating to "Send without a note" button using keyboard...');
          
          // Press Tab 3 times to navigate through modal elements
          await page.keyboard.press('Tab');
          await page.waitForTimeout(200); // Small delay between key presses
          await page.keyboard.press('Tab');
          await page.waitForTimeout(200);
          await page.keyboard.press('Tab');
          await page.waitForTimeout(200);
          
          // Press Enter to click the "Send without a note" button
          await page.keyboard.press('Enter');
          await page.waitForTimeout(2000);
          
          console.log(`  ✓ Sent connection request using keyboard navigation`);
        } catch (modalError) {
          console.log(`  ⚠️  Error handling modal: ${modalError.message}`);
        }

        added++;
        addedNames.push(personName);
        console.log(`  ✓ Successfully added connection ${added}/${count}: ${personName}`);
        
        // Insert connection into database
        if (db) {
          try {
            await db('connections').insert({
              personName: personName,
              status: 'request pending'
            });
            console.log(`  💾 Saved connection to database: ${personName}`);
          } catch (dbError) {
            console.error(`  ⚠️  Error saving connection to database: ${dbError.message}`);
            errors.push(`Database error for ${personName}: ${dbError.message}`);
          }
        }

        // Check if we've reached our target count
        if (added >= count) {
          console.log(`✓ Reached target count of ${count} connections!`);
          break;
        }

        // Wait between requests to avoid rate limiting
        await page.waitForTimeout(2000);

        } catch (error) {
          console.error(`  ✗ Error adding connection: ${error.message}`);
          errors.push(`Connection error: ${error.message}`);
        }
      }
      
      // If we skipped all links, trigger next page logic
      if (skippedCount === linksToClick.length && linksToClick.length > 0) {
        console.log('All links were invalid, will try next page...');
        // Force the next page check by setting linksToClick to empty
        connectLinks = [];
      }
      
      // Break out of while loop if we've reached our count
      if (added >= count) {
        break;
      }
    }

  } catch (error) {
    console.error('Error in LinkedIn automation:', error.message);
    
    // Handle connection errors gracefully
    const isConnectionError = error.message && (
      error.message.includes('socket hang up') || 
      error.message.includes('ECONNRESET') ||
      error.message.includes('Target closed') ||
      error.code === 'ECONNRESET'
    );
    
    if (isConnectionError && added > 0) {
      console.log(`Partial success: Added ${added} connections before error`);
      return { added, errors: [...errors, 'Browser disconnected'], names: addedNames };
    }
    
    if (isConnectionError) {
      throw new Error('Browser connection failed. Please try again.');
    }
    
    if (error.message.includes('frame was detached')) {
      throw new Error('Navigation error: LinkedIn may have redirected or blocked the automation.');
    }
    
    throw error;
    
  } finally {
    // Clean up browser
    if (browser) {
      try {
        if (browser.isConnected()) {
          await browser.close();
        } else {
          // Browser already disconnected, try to close pages
          const pages = await browser.pages();
          for (const p of pages) {
            try {
              await p.close();
            } catch (e) {}
          }
          try {
            await browser.close();
          } catch (e) {}
        }
      } catch (closeError) {
        console.error('Error closing browser:', closeError.message);
      }
    }
  }

  return { added, errors, names: addedNames };
}

/**
 * Checks if a person is in the LinkedIn connections list
 * @param {Object} options - Configuration options
 * @param {string} options.personName - Name of the person to check
 * @param {string} options.email - LinkedIn email
 * @param {string} options.password - LinkedIn password
 * @param {Object} options.db - Database connection (knex instance)
 * @returns {Promise<boolean>} True if person is in connections, false otherwise
 */
async function checkIfPersonIsConnected({ personName, email, password, db }) {
  // Configuration from environment variables
  const headlessMode = process.env.HEADLESS === 'true';
  const slowMo = process.env.SLOW_MO ? parseInt(process.env.SLOW_MO) : 50;
  const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  
  let browser = null;
  let page = null;

  try {
    // ============================================
    // BROWSER SETUP
    // ============================================
    console.log('Launching browser to check connections...');
    
    const launchOptions = {
      headless: headlessMode,
      slowMo: headlessMode ? 0 : slowMo,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--disable-dev-shm-usage'
      ],
      ignoreHTTPSErrors: true,
      defaultViewport: null
    };
    
    // Use system Chrome if available, otherwise use bundled Chromium
    try {
      const fs = require('fs');
      // Common Chrome/Chromium paths to check (in order of preference)
      const chromePaths = [
        chromePath, // User-specified path
        '/usr/bin/google-chrome', // Render/Ubuntu
        '/usr/bin/chromium-browser', // Alternative Render path
        '/usr/bin/chromium', // Another alternative
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' // macOS default
      ];
      
      for (const path of chromePaths) {
        if (fs.existsSync(path)) {
          launchOptions.executablePath = path;
          console.log(`Using Chrome at: ${path}`);
          break;
        }
      }
    } catch (e) {
      // Use bundled Chromium if Chrome check fails
      console.log('Using bundled Chromium (no system Chrome found)');
    }
    
    browser = await puppeteer.launch(launchOptions);
    
    // Set up browser event handlers
    browser.on('disconnected', () => {
      console.log('⚠️  Browser disconnected');
    });

    if (!browser.isConnected()) {
      throw new Error('Browser failed to connect');
    }

    // ============================================
    // PAGE SETUP
    // ============================================
    page = await browser.newPage();
    
    // Configure page to appear more like a real browser
    await page.setViewport({ width: 1920, height: 1080 });
    await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
    
    // Remove webdriver property to avoid detection
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => false,
      });
    });

    // ============================================
    // LOGIN PROCESS
    // ============================================
    console.log('Navigating to LinkedIn login...');
    await page.goto('https://www.linkedin.com/login', {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });
    
    await page.waitForTimeout(2000);

    // Wait for and fill login form
    console.log('Logging in...');
    const usernameField = await page.waitForSelector('#username', { timeout: 15000 });
    const passwordField = await page.waitForSelector('#password', { timeout: 15000 });
    
    await usernameField.click({ clickCount: 3 });
    await usernameField.type(email, { delay: 100 });
    
    await passwordField.click({ clickCount: 3 });
    await passwordField.type(password, { delay: 100 });
    
    // Submit login and wait for navigation
    const navigationPromise = Promise.race([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null),
      page.waitForFunction(() => {
        return !window.location.href.includes('/login') && 
               !window.location.href.includes('/checkpoint');
      }, { timeout: 30000 }).catch(() => null),
    ]);
    
    await page.click('button[type="submit"]');
    await navigationPromise;
    await page.waitForTimeout(3000);

    // Verify login success
    const currentUrl = page.url();
    if (currentUrl.includes('/login') || currentUrl.includes('/checkpoint')) {
      throw new Error('Login failed. Please check your credentials or complete any security challenges.');
    }
    console.log('✓ Login successful');

    // ============================================
    // NAVIGATE TO CONNECTIONS PAGE
    // ============================================
    console.log(`Navigating to connections page to search for: ${personName}`);
    await page.goto('https://www.linkedin.com/mynetwork/invite-connect/connections/', {
      waitUntil: 'domcontentloaded',
      timeout: 60000
    });
    
    // Wait for page to start loading
    await page.waitForTimeout(2000);
    
    // Verify we're on the connections page
    const connectionsUrl = page.url();
    if (!connectionsUrl.includes('/connections')) {
      throw new Error('Failed to navigate to connections page');
    }
    console.log('✓ Successfully navigated to connections page');

    // ============================================
    // SEARCH FOR THE PERSON
    // ============================================
    console.log(`Searching for "${personName}" in connections...`);
    
    // Find the input with placeholder "Search by name"
    let searchInput = null;
    let attempts = 0;
    const maxAttempts = 5;
    
    // Try to find the search input with retries
    while (!searchInput && attempts < maxAttempts) {
      attempts++;
      console.log(`Attempt ${attempts} to find search input...`);
      
      try {
        // Wait a bit for the page to render
        await page.waitForTimeout(2000);
        
        // Try to find the input with placeholder "Search by name"
        const inputs = await page.$$('input');
        console.log(`Found ${inputs.length} input elements`);
        
        for (const input of inputs) {
          try {
            const placeholder = await input.evaluate(el => el.getAttribute('placeholder') || '');
            const isInNav = await input.evaluate(el => {
              return !!el.closest('nav[role="navigation"]') || 
                     !!el.closest('[class*="global-nav"]') ||
                     !!el.closest('[class*="search-global"]');
            });
            
            const isVisible = await input.evaluate(el => el.offsetParent !== null);
            
            console.log(`Input placeholder: "${placeholder}", isInNav: ${isInNav}, isVisible: ${isVisible}`);
            
            // Check if it has "Search by name" placeholder and is not in nav
            if (placeholder.toLowerCase().includes('search by name') && !isInNav && isVisible) {
              searchInput = input;
              console.log('✓ Found "Search by name" input');
              break;
            }
          } catch (e) {
            // Skip this input if we can't evaluate it
            continue;
          }
        }
        
        if (!searchInput && attempts < maxAttempts) {
          console.log(`Search input not found, waiting before retry...`);
          await page.waitForTimeout(2000);
        }
      } catch (error) {
        console.log(`⚠️  Error on attempt ${attempts}: ${error.message}`);
        if (attempts < maxAttempts) {
          await page.waitForTimeout(2000);
        }
      }
    }
    
    if (searchInput) {
      try {
        // Click and type in the search input
        console.log('Clicking search input...');
        await searchInput.click({ clickCount: 3 });
        await page.waitForTimeout(500);
        console.log('Typing name...');
        await searchInput.type(personName, { delay: 100 });
        await page.waitForTimeout(2000); // Wait for search results to filter
        console.log(`✓ Typed "${personName}" in search input`);
        
        // Press Tab 4 times to navigate to the highlighted connection
        console.log('Pressing Tab 4 times to navigate to highlighted connection...');
        for (let i = 0; i < 4; i++) {
          await page.keyboard.press('Tab');
          await page.waitForTimeout(200); // Small delay between key presses
        }
        await page.waitForTimeout(500); // Wait for focus to settle
        
        // Check if the currently focused/highlighted element contains the person's name
        const isFound = await page.evaluate((name) => {
          const nameLower = name.toLowerCase();
          const nameParts = nameLower.split(' ').filter(part => part.length > 0);
          
          // Get the currently focused element
          const focusedElement = document.activeElement;
          if (!focusedElement) {
            return false;
          }
          
          // Get text content from the focused element and its container
          // The focused element might be a link or button, so we check its text and parent container
          const focusedText = (focusedElement.textContent || '').toLowerCase();
          const focusedAriaLabel = (focusedElement.getAttribute('aria-label') || '').toLowerCase();
          
          // Also check parent container for the name
          let container = focusedElement;
          let containerText = focusedText;
          
          // Try to find a parent container that might contain the full name
          for (let i = 0; i < 5 && container; i++) {
            container = container.parentElement;
            if (container) {
              containerText = (container.textContent || '').toLowerCase();
              // Check if all name parts appear in this container
              if (nameParts.every(part => containerText.includes(part))) {
                // Verify the name appears as a prominent element (not just mentioned)
                // Look for profile links or headings that match
                const profileLinks = container.querySelectorAll('a[href*="/in/"]');
                for (const link of profileLinks) {
                  const linkText = (link.textContent || '').toLowerCase().trim();
                  const href = (link.getAttribute('href') || '').toLowerCase();
                  
                  // Skip message/connect buttons
                  if (href.includes('messaging') || 
                      href.includes('connect') || 
                      href.includes('invitation') ||
                      linkText === 'message' ||
                      linkText === 'connect') {
                    continue;
                  }
                  
                  // Check if link text matches the name (all parts)
                  if (nameParts.every(part => linkText.includes(part)) && 
                      linkText.length < 100 &&
                      linkText.length > 0) {
                    return true;
                  }
                }
                
                // Also check for bold text or headings
                const boldElements = container.querySelectorAll('strong, b, h1, h2, h3, h4, span[class*="title"], span[class*="name"]');
                for (const boldEl of boldElements) {
                  const boldText = (boldEl.textContent || '').toLowerCase().trim();
                  if (nameParts.every(part => boldText.includes(part)) && 
                      boldText.length < 100 &&
                      boldText.length > 0 &&
                      !boldText.includes('message') &&
                      !boldText.includes('connect')) {
                    return true;
                  }
                }
              }
            }
          }
          
          // Fallback: check if focused element or its immediate text contains all name parts
          const allFocusedText = (focusedText + ' ' + focusedAriaLabel).toLowerCase();
          if (nameParts.every(part => allFocusedText.includes(part))) {
            return true;
          }
          
          return false;
        }, personName);
        
        if (isFound) {
          console.log(`✓ Found "${personName}" in connections`);
          
          // Update database to set status to "Connection Accepted"
          if (db) {
            try {
              const updated = await db('connections')
                .where({ personName: personName })
                .update({ status: 'Connection Accepted' });
              
              if (updated > 0) {
                console.log(`  💾 Updated connection status to "Connection Accepted" for: ${personName}`);
              } else {
                console.log(`  ⚠️  No connection record found in database for: ${personName}`);
              }
            } catch (dbError) {
              console.error(`  ⚠️  Error updating connection status in database: ${dbError.message}`);
            }
          }
          
          return true;
        } else {
          console.log(`✗ "${personName}" not found in connections`);
          return false;
        }
      } catch (typeError) {
        console.log(`⚠️  Error typing in search input or checking connection: ${typeError.message}`);
        return false;
      }
    } else {
      console.log('⚠️  Could not find "Search by name" input after all attempts');
      return false;
    }

  } catch (error) {
    console.error('Error checking connections:', error.message);
    throw error;
    
  } finally {
    // Clean up browser
    if (browser) {
      try {
        if (browser.isConnected()) {
          await browser.close();
        } else {
          // Browser already disconnected, try to close pages
          const pages = await browser.pages();
          for (const p of pages) {
            try {
              await p.close();
            } catch (e) {}
          }
          try {
            await browser.close();
          } catch (e) {}
        }
      } catch (closeError) {
        console.error('Error closing browser:', closeError.message);
      }
    }
  }
  
  return false;
}

module.exports = { addLinkedInConnections, checkIfPersonIsConnected };
